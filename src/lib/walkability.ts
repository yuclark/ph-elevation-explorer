import type * as MapLibreGL from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";
import {
  encodeRgbaPng,
  fetchDecodedDemTile,
  getPixelMetersAtTile,
} from "./smooth-terrarium";
import { classifyPagasaHeatIndex, type PagasaHeatCategory } from "./urban-heat";

export const WALKABILITY_PROTOCOL = "walkability";
export const WALKABILITY_TILE_URL = `${WALKABILITY_PROTOCOL}://{z}/{x}/{y}`;
export const WALKABILITY_URBAN_MIN_ZOOM = 13.5;

export interface UrbanFormSample {
  buildingCount: number;
  avgBuildingHeightM: number;
  roadSegmentCount: number;
  pedestrianPathCount: number;
  greenFeatureCount: number;
  waterFeatureCount: number;
}

export interface WalkabilityAssessment {
  overallScore: number;
  ratingLabel: "Excellent" | "Comfortable" | "Fair" | "Challenging" | "Poor";
  ratingColor: string;
  thermalScore: number;
  gradeScore: number;
  urbanFormScore: number | null;
  needsZoomForUrbanForm: boolean;
  slopePercent: number;
  slopeLabel: string;
  heatIndexC: number | null;
  heatCategory: PagasaHeatCategory | null;
  bestNote: string;
  worstNote: string;
}

const MAX_WALK_PNG_CACHE = 120;
const walkPngCache = new Map<string, ArrayBuffer>();
let isWalkProtocolRegistered = false;

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function classifySlopeGrade(slopePercent: number): {
  label: string;
  color: string;
} {
  const s = Number.isFinite(slopePercent) ? Math.max(0, slopePercent) : 0;
  if (s < 3) return { label: "Flat / Easy", color: "#58b688" };
  if (s < 8) return { label: "Gentle grade", color: "#d6b256" };
  if (s < 15) return { label: "Hilly climb", color: "#e27a3a" };
  return { label: "Steep grade", color: "#d0423e" };
}

/**
 * Thermal comfort sub-score (0–100) derived from live PAGASA Heat Index,
 * cooling breeze (wind speed km/h), and solar UV index.
 */
export function computeThermalComfortScore(params: {
  heatIndexC: number;
  windSpeedKmh: number;
  uvIndex: number;
}): number {
  const hi = Number.isFinite(params.heatIndexC) ? params.heatIndexC : 30;
  const wind = Number.isFinite(params.windSpeedKmh) ? Math.max(0, params.windSpeedKmh) : 8;
  const uv = Number.isFinite(params.uvIndex) ? Math.max(0, params.uvIndex) : 4;

  // Base thermal score from PAGASA Heat Index tiers
  let base: number;
  if (hi <= 25) {
    base = 96;
  } else if (hi < 27) {
    base = 96 - ((hi - 25) / 2) * 8;
  } else if (hi < 33) {
    base = 88 - ((hi - 27) / 6) * 20;
  } else if (hi < 42) {
    base = 68 - ((hi - 33) / 9) * 30;
  } else if (hi < 52) {
    base = 38 - ((hi - 42) / 10) * 26;
  } else {
    base = Math.max(2, 12 - (hi - 52) * 2);
  }

  // Gentle breeze improves evaporative comfort; gale winds reduce comfort
  let windAdj = 0;
  if (wind >= 6 && wind <= 24) {
    windAdj = 4 + Math.min(4, (wind - 6) * 0.3);
  } else if (wind > 40) {
    windAdj = -Math.min(12, (wind - 40) * 0.4);
  }

  // UV exposure penalty during strong tropical midday sun
  let uvPenalty = 0;
  if (uv >= 11) uvPenalty = 14;
  else if (uv >= 8) uvPenalty = 9 + ((uv - 8) / 3) * 5;
  else if (uv >= 6) uvPenalty = 4 + ((uv - 6) / 2) * 5;
  else if (uv >= 3) uvPenalty = ((uv - 3) / 3) * 4;

  return clampScore(base + windAdj - uvPenalty);
}

/**
 * Terrain grade / walkable slope sub-score (0–100) from DEM slope %.
 * Flat <3% grades score high; steep upland hills reduce walking ease.
 */
export function computeTerrainGradeScore(slopePercent: number): number {
  const s = Number.isFinite(slopePercent) ? Math.max(0, slopePercent) : 0;

  if (s < 3) {
    return clampScore(100 - (s / 3) * 8);
  }
  if (s < 6) {
    return clampScore(92 - ((s - 3) / 3) * 17);
  }
  if (s < 10) {
    return clampScore(75 - ((s - 6) / 4) * 23);
  }
  if (s < 15) {
    return clampScore(52 - ((s - 10) / 5) * 22);
  }
  return clampScore(Math.max(5, 30 - (s - 15) * 1.5));
}

/**
 * Urban form, street-canyon shade & connectivity sub-score (0–100)
 * computed from already-loaded OpenFreeMap vector features around the target.
 */
export function computeUrbanFormScore(sample: UrbanFormSample): number {
  const buildings = Math.max(0, sample.buildingCount);
  const avgHeight = Math.max(0, sample.avgBuildingHeightM);
  const roads = Math.max(0, sample.roadSegmentCount);
  const pedPaths = Math.max(0, sample.pedestrianPathCount);
  const green = Math.max(0, sample.greenFeatureCount);
  const water = Math.max(0, sample.waterFeatureCount);

  // Street & pedestrian connectivity (0..40)
  const connectivity =
    Math.min(26, roads * 2.4) + Math.min(14, pedPaths * 4.5);

  // Shade proxy: moderate-to-tall structures cast street-canyon shade,
  // while low-rise sprawling blocks without green retain afternoon heat
  let shade = 12;
  if (buildings > 0) {
    const heightShade = Math.min(24, (avgHeight / 28) * 24);
    const densityCoverage = Math.min(12, buildings * 0.45);
    const heatTrapPenalty =
      buildings > 35 && avgHeight < 9 && green === 0 ? 10 : 0;
    shade = Math.max(6, heightShade + densityCoverage - heatTrapPenalty);
  }

  // Green parks, tree cover & cooling water proximity (0..30)
  const greenWater = Math.min(24, green * 8.5) + Math.min(6, water * 4);

  return clampScore(connectivity + shade + greenWater);
}

/**
 * Sample already-loaded OpenFreeMap vector features around a target point
 * at zoom >= 13.5 without calling any external Overpass API.
 */
export function sampleUrbanFormFromMap(
  map: MapLibreMap,
  lng: number,
  lat: number,
  layerIds: {
    buildings: string;
    roads: string;
    parks: string;
    green: string;
    water: string;
  }
): UrbanFormSample | null {
  if (map.getZoom() < WALKABILITY_URBAN_MIN_ZOOM) return null;

  let pt: { x: number; y: number };
  try {
    pt = map.project([lng, lat]);
  } catch {
    return null;
  }

  const canvas = map.getCanvas();
  if (
    !Number.isFinite(pt.x) ||
    !Number.isFinite(pt.y) ||
    pt.x < -80 ||
    pt.y < -80 ||
    pt.x > canvas.clientWidth + 80 ||
    pt.y > canvas.clientHeight + 80
  ) {
    return null;
  }

  const r = 74;
  const bbox: [[number, number], [number, number]] = [
    [pt.x - r, pt.y - r],
    [pt.x + r, pt.y + r],
  ];

  const queryLayers = [
    layerIds.buildings,
    layerIds.roads,
    layerIds.parks,
    layerIds.green,
    layerIds.water,
  ].filter((id) => Boolean(map.getLayer(id)));

  if (queryLayers.length === 0) return null;

  const features = map.queryRenderedFeatures(bbox, { layers: queryLayers });

  let buildingCount = 0;
  let heightSum = 0;
  let roadSegmentCount = 0;
  let pedestrianPathCount = 0;
  let greenFeatureCount = 0;
  let waterFeatureCount = 0;

  for (const feat of features) {
    const lid = feat.layer.id;
    const props = (feat.properties ?? {}) as Record<string, unknown>;
    if (lid === layerIds.buildings) {
      buildingCount++;
      const h = Number(props.render_height ?? props.height ?? 8);
      heightSum += Number.isFinite(h) && h > 0 ? h : 8;
    } else if (lid === layerIds.roads) {
      roadSegmentCount++;
      const cls = String(props.class ?? "").toLowerCase();
      if (cls === "path" || cls === "footway" || cls === "pedestrian" || cls === "track") {
        pedestrianPathCount++;
      }
    } else if (lid === layerIds.parks || lid === layerIds.green) {
      greenFeatureCount++;
    } else if (lid === layerIds.water) {
      waterFeatureCount++;
    }
  }

  return {
    buildingCount,
    avgBuildingHeightM: buildingCount > 0 ? heightSum / buildingCount : 0,
    roadSegmentCount,
    pedestrianPathCount,
    greenFeatureCount,
    waterFeatureCount,
  };
}

/**
 * Combine Thermal Comfort, Terrain Grade, and (when zoomed to z13.5+) Urban Form
 * into a transparent 0–100 Walkability & Thermal Comfort breakdown.
 */
export function computeCompositeWalkabilityScore(params: {
  thermalScore: number;
  gradeScore: number;
  urbanFormScore: number | null;
  slopePercent: number;
  heatIndexC: number | null;
}): WalkabilityAssessment {
  const thermalScore = clampScore(params.thermalScore);
  const gradeScore = clampScore(params.gradeScore);
  const urbanFormScore =
    params.urbanFormScore !== null ? clampScore(params.urbanFormScore) : null;
  const slopePercent = Number.isFinite(params.slopePercent)
    ? Math.max(0, Math.round(params.slopePercent * 10) / 10)
    : 0;

  const overallScore =
    urbanFormScore !== null
      ? clampScore(0.4 * thermalScore + 0.3 * gradeScore + 0.3 * urbanFormScore)
      : clampScore(0.57 * thermalScore + 0.43 * gradeScore);

  let ratingLabel: WalkabilityAssessment["ratingLabel"];
  let ratingColor: string;
  if (overallScore >= 80) {
    ratingLabel = "Excellent";
    ratingColor = "#58b688";
  } else if (overallScore >= 65) {
    ratingLabel = "Comfortable";
    ratingColor = "#84c078";
  } else if (overallScore >= 48) {
    ratingLabel = "Fair";
    ratingColor = "#e2b659";
  } else if (overallScore >= 32) {
    ratingLabel = "Challenging";
    ratingColor = "#e5823c";
  } else {
    ratingLabel = "Poor";
    ratingColor = "#df4f3a";
  }

  const slopeClass = classifySlopeGrade(slopePercent);
  const heatCategory =
    params.heatIndexC !== null && Number.isFinite(params.heatIndexC)
      ? classifyPagasaHeatIndex(params.heatIndexC)
      : null;

  const factorEntries: Array<{
    score: number;
    goodText: string;
    weakText: string;
  }> = [
    {
      score: gradeScore,
      goodText: `${slopeClass.label} (${slopePercent.toFixed(1)}% grade)`,
      weakText: `Steep terrain (${slopePercent.toFixed(1)}% grade)`,
    },
    {
      score: thermalScore,
      goodText: heatCategory
        ? `${heatCategory.label} thermal load (${Math.round(params.heatIndexC!)}°C HI)`
        : "Mild thermal load",
      weakText: heatCategory
        ? `${heatCategory.label} heat stress (${Math.round(params.heatIndexC!)}°C HI)`
        : "Elevated heat stress",
    },
  ];

  if (urbanFormScore !== null) {
    factorEntries.push({
      score: urbanFormScore,
      goodText: "Good street connectivity & shade/green access",
      weakText: "Limited shade, parks, or pedestrian paths nearby",
    });
  }

  factorEntries.sort((a, b) => b.score - a.score);
  const bestNote = factorEntries[0].goodText;
  const worstNote = factorEntries[factorEntries.length - 1].weakText;

  return {
    overallScore,
    ratingLabel,
    ratingColor,
    thermalScore,
    gradeScore,
    urbanFormScore,
    needsZoomForUrbanForm: urbanFormScore === null,
    slopePercent,
    slopeLabel: slopeClass.label,
    heatIndexC: params.heatIndexC,
    heatCategory,
    bestNote,
    worstNote,
  };
}

function renderWalkabilitySlopeTileRgba(
  grid: Float32Array,
  w: number,
  h: number,
  z: number,
  y: number
): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  const pixelMeters = getPixelMetersAtTile(z, y, w);
  const wMax = w - 1;
  const hMax = h - 1;

  for (let py = 0; py < h; py++) {
    const row = py * w;
    const ym = (py > 0 ? py - 1 : 0) * w;
    const yp = (py < hMax ? py + 1 : hMax) * w;
    const dyMeters = Math.max(
      1,
      ((py < hMax ? py + 1 : hMax) - (py > 0 ? py - 1 : 0)) * pixelMeters
    );

    for (let px = 0; px < w; px++) {
      const idx = row + px;
      const elev = grid[idx];
      if (elev <= -0.5) continue;

      const xm = px > 0 ? px - 1 : 0;
      const xp = px < wMax ? px + 1 : wMax;
      const dxMeters = Math.max(1, (xp - xm) * pixelMeters);

      const left = Math.max(0, grid[row + xm]);
      const right = Math.max(0, grid[row + xp]);
      const up = Math.max(0, grid[ym + px]);
      const down = Math.max(0, grid[yp + px]);

      const dzdx = (right - left) / dxMeters;
      const dzdy = (down - up) / dyMeters;
      const slopePercent = Math.min(100, Math.hypot(dzdx, dzdy) * 100);

      const o = idx * 4;
      if (slopePercent < 3) {
        // Walkable flat corridor — calm sage-emerald
        rgba[o] = 74;
        rgba[o + 1] = 178;
        rgba[o + 2] = 128;
        rgba[o + 3] = 84;
      } else if (slopePercent < 8) {
        // Gentle grade — warm ochre gold
        rgba[o] = 214;
        rgba[o + 1] = 178;
        rgba[o + 2] = 86;
        rgba[o + 3] = 96;
      } else if (slopePercent < 15) {
        // Hilly — burnt orange
        rgba[o] = 226;
        rgba[o + 1] = 122;
        rgba[o + 2] = 58;
        rgba[o + 3] = 132;
      } else {
        // Steep — crimson-terracotta
        rgba[o] = 208;
        rgba[o + 1] = 66;
        rgba[o + 2] = 62;
        rgba[o + 3] = 166;
      }
    }
  }

  return rgba;
}

export function registerWalkabilityProtocol(maplibregl: typeof MapLibreGL): void {
  if (isWalkProtocolRegistered) return;
  isWalkProtocolRegistered = true;

  maplibregl.addProtocol(WALKABILITY_PROTOCOL, async (params, abortController) => {
    const match = params.url.match(/walkability:\/\/(\d+)\/(\d+)\/(\d+)/);
    if (!match) {
      throw new Error(`Invalid walkability URL: ${params.url}`);
    }

    const z = Number.parseInt(match[1], 10);
    const x = Number.parseInt(match[2], 10);
    const y = Number.parseInt(match[3], 10);

    const cacheKey = `${z}/${x}/${y}`;
    const cached = walkPngCache.get(cacheKey);
    if (cached) {
      walkPngCache.delete(cacheKey);
      walkPngCache.set(cacheKey, cached);
      return { data: cached.slice(0) };
    }

    const tile = await fetchDecodedDemTile(z, x, y, abortController.signal);
    const rgba = renderWalkabilitySlopeTileRgba(
      tile.analysisElevations,
      tile.width,
      tile.height,
      z,
      y
    );
    const pngBuffer = encodeRgbaPng(rgba, tile.width, tile.height);

    if (walkPngCache.size >= MAX_WALK_PNG_CACHE) {
      const oldestKey = walkPngCache.keys().next().value;
      if (oldestKey !== undefined) walkPngCache.delete(oldestKey);
    }
    walkPngCache.set(cacheKey, pngBuffer);
    return { data: pngBuffer.slice(0) };
  });
}

import type * as MapLibreGL from "maplibre-gl";
import type { CoastDistanceResult } from "./coast-distance";
import type { FloodSubMode } from "./ph-presets";
import {
  computeMultiScaleValleyDepth,
  encodeRgbaPng,
  fetchDecodedDemTile,
  getPixelMetersAtTile,
} from "./smooth-terrarium";
import type { PagasaRainfallAdvisory, WeatherSnapshot } from "./weather-client";

export const FLOOD_AWARE_PROTOCOL = "flood-aware";
export const FLOOD_MIN_DEPTH_M = 0;
export const FLOOD_MAX_DEPTH_M = 15;
export const DEFAULT_FLOOD_DEPTH_M = 1.5;

export const UP_NOAH_URL = "https://noah.up.edu.ph/know-your-hazards";

export const FLOOD_DISCLAIMER =
  "30m DEM topographic basin estimate + Open-Meteo — check UP NOAH & PAGASA for official LiDAR flood hazard maps.";

export interface FloodWaterPreset {
  depthMeters: number;
  label: string;
  caption: string;
}

export const FLOOD_WATER_PRESETS: readonly FloodWaterPreset[] = [
  { depthMeters: 0.5, label: "0.5m", caption: "Ankle/Knee" },
  { depthMeters: 1.5, label: "1.5m", caption: "Waist/Chest" },
  { depthMeters: 3.0, label: "3.0m", caption: "1-Storey" },
  { depthMeters: 5.0, label: "5.0m", caption: "Severe Surge" },
];

export type FloodSusceptibilityTier = "none" | "low" | "medium" | "high";

export interface FloodSusceptibilityResult {
  score: number;
  tier: FloodSusceptibilityTier;
}

export interface FloodExposureAssessment {
  overallTier: "Low" | "Moderate" | "Elevated" | "High";
  overallColor: string;
  terrainSusceptibility: FloodSusceptibilityResult;
  inundatedAtWaterLevel: boolean;
  inundationDepthMeters: number;
  coastalSurgeFlag: boolean;
  rainfallAdvisory: PagasaRainfallAdvisory | null;
  summary: string;
}

const MAX_FLOOD_PNG_CACHE = 120;
const floodPngCache = new Map<string, ArrayBuffer>();
let isFloodProtocolRegistered = false;

export function clampFloodDepth(depthMeters: number): number {
  if (!Number.isFinite(depthMeters)) return DEFAULT_FLOOD_DEPTH_M;
  const clamped = Math.max(FLOOD_MIN_DEPTH_M, Math.min(FLOOD_MAX_DEPTH_M, depthMeters));
  return Math.round(clamped * 10) / 10;
}

export function buildFloodOverlayTileUrl(
  subMode: FloodSubMode,
  waterLevelMeters: number
): string {
  const safeMode: FloodSubMode = subMode === "susceptibility" ? "susceptibility" : "rise";
  const depthDeci =
    safeMode === "rise" ? Math.round(clampFloodDepth(waterLevelMeters) * 10) : 0;
  return `${FLOOD_AWARE_PROTOCOL}://${safeMode}/${depthDeci}/{z}/{x}/{y}`;
}

/**
 * Compute simulated water inundation depth (meters) for terrain at `elevationMeters`
 * under a uniform `waterLevelMeters` rise scenario.
 * Only shades terrain above sea level (`elevation > -0.5`) and at or below `waterLevel`.
 */
export function computeInundationDepth(
  elevationMeters: number,
  waterLevelMeters: number
): number {
  if (!Number.isFinite(elevationMeters) || !Number.isFinite(waterLevelMeters)) {
    return 0;
  }
  const waterLevel = clampFloodDepth(waterLevelMeters);
  if (waterLevel <= 0) return 0;
  if (elevationMeters <= -0.5 || elevationMeters > waterLevel) return 0;

  const effectiveElev = Math.max(0, elevationMeters);
  const depth = waterLevel - effectiveElev;
  return Math.max(0, Math.min(FLOOD_MAX_DEPTH_M, depth));
}

/**
 * Compute recalibrated topographic basin / pooling index (0–1) from DEM elevation,
 * local slope %, and multi-scale valley confinement depth (`depressionMeters`).
 *
 * Unlike naive flat-lowland heuristics, flat raised ground (e.g., 10–30 m urban
 * terraces with `depressionMeters <= 2 m`) scores "none" so safe subdivisions are
 * not falsely flagged High Risk. High scores require either:
 *  1) genuine multi-scale valley/basin confinement (water drains inward), OR
 *  2) ultra-low coastal/tidal flat elevation (<= 3.5 m).
 */
export function computeFloodSusceptibilityScore(
  elevationMeters: number,
  slopePercent: number,
  depressionMeters: number
): FloodSusceptibilityResult {
  if (!Number.isFinite(elevationMeters) || elevationMeters <= -0.5) {
    return { score: 0, tier: "none" };
  }

  const elev = Math.max(0, elevationMeters);
  const slope = Number.isFinite(slopePercent)
    ? Math.max(0, Math.min(100, slopePercent))
    : 0;
  const valleyDepth = Number.isFinite(depressionMeters)
    ? Math.max(-50, Math.min(50, depressionMeters))
    : 0;

  // Flatness factor: steep slopes shed water quickly and cannot pool
  let flatness: number;
  if (slope <= 1.8) {
    flatness = 1.0;
  } else if (slope <= 5.5) {
    flatness = 1.0 - ((slope - 1.8) / 3.7) * 0.55;
  } else if (slope <= 12) {
    flatness = 0.45 - ((slope - 5.5) / 6.5) * 0.37;
  } else {
    flatness = 0;
  }

  if (flatness <= 0) {
    return { score: 0, tier: "none" };
  }

  // 1. Ultra-low coastal / tidal flat surge factor (only <= 3.5 m, not raised ridges)
  let coastalFactor = 0;
  if (valleyDepth >= -1.5 && elev <= 3.5) {
    if (elev <= 1.2) {
      coastalFactor = 1.0;
    } else if (elev <= 2.5) {
      coastalFactor = 1.0 - ((elev - 1.2) / 1.3) * 0.45;
    } else {
      coastalFactor = 0.55 * (1 - (elev - 2.5) / 1.0);
    }
  }
  const coastalScore = coastalFactor * flatness;

  // 2. Multi-scale valley / topographic catch-basin confinement factor
  let basinFactor = 0;
  if (valleyDepth > 2.0) {
    if (valleyDepth <= 7.0) {
      basinFactor = ((valleyDepth - 2.0) / 5.0) * 0.58;
    } else if (valleyDepth <= 18.0) {
      basinFactor = 0.58 + ((valleyDepth - 7.0) / 11.0) * 0.42;
    } else {
      basinFactor = 1.0;
    }
  }

  // Lower-elevation alluvial valleys receive larger upstream watershed runoff than upland hollows
  let lowlandBoost: number;
  if (elev <= 25) {
    lowlandBoost = 1.0;
  } else if (elev <= 100) {
    lowlandBoost = 1.0 - ((elev - 25) / 75) * 0.35;
  } else if (elev <= 350) {
    lowlandBoost = 0.65 - ((elev - 100) / 250) * 0.27;
  } else {
    lowlandBoost = 0.32;
  }

  const valleyScore = basinFactor * flatness * lowlandBoost;
  const score = Math.max(0, Math.min(1, Math.max(coastalScore, valleyScore)));

  let tier: FloodSusceptibilityTier;
  if (score >= 0.68) tier = "high";
  else if (score >= 0.44) tier = "medium";
  else if (score >= 0.24) tier = "low";
  else tier = "none";

  return { score, tier };
}

/**
 * Combine terrain metrics, coastal proximity, water-level scenario, and live
 * Open-Meteo rainfall into a concise Flood Exposure Readout.
 */
export function assessFloodExposure(params: {
  elevationMeters: number | null;
  slopePercent: number | null;
  depressionMeters: number | null;
  coast: CoastDistanceResult | null;
  weather: WeatherSnapshot | null;
  floodSubMode: FloodSubMode;
  waterLevelMeters: number;
}): FloodExposureAssessment {
  const {
    elevationMeters,
    slopePercent,
    depressionMeters,
    coast,
    weather,
    floodSubMode,
    waterLevelMeters,
  } = params;

  const elev = elevationMeters !== null && Number.isFinite(elevationMeters) ? elevationMeters : 0;
  const slope = slopePercent !== null && Number.isFinite(slopePercent) ? slopePercent : 2;
  const dep = depressionMeters !== null && Number.isFinite(depressionMeters) ? depressionMeters : 0;

  const terrainSusceptibility = computeFloodSusceptibilityScore(elev, slope, dep);
  const inundationDepthMeters = computeInundationDepth(elev, waterLevelMeters);
  const inundatedAtWaterLevel =
    elev > -0.5 && waterLevelMeters > 0 && elev <= waterLevelMeters;

  const coastalSurgeFlag = Boolean(
    coast && coast.onLand && coast.distanceMeters <= 1500 && elev <= 3.0
  );

  const rainfallAdvisory = weather?.rainfallAdvisory ?? null;
  const rainBoost =
    rainfallAdvisory?.tier === "red"
      ? 0.48
      : rainfallAdvisory?.tier === "orange"
      ? 0.34
      : rainfallAdvisory?.tier === "yellow"
      ? 0.18
      : (weather?.rainfallPast24hMm ?? 0) >= 80
      ? 0.12
      : 0;

  const combinedScore = Math.min(
    1,
    terrainSusceptibility.score + rainBoost + (coastalSurgeFlag ? 0.12 : 0)
  );

  let overallTier: FloodExposureAssessment["overallTier"];
  let overallColor: string;
  if (combinedScore >= 0.72 || (floodSubMode === "rise" && inundationDepthMeters >= 2.0)) {
    overallTier = "High";
    overallColor = "#df4f3a";
  } else if (
    combinedScore >= 0.48 ||
    (floodSubMode === "rise" && inundatedAtWaterLevel)
  ) {
    overallTier = "Elevated";
    overallColor = "#e5823c";
  } else if (combinedScore >= 0.26) {
    overallTier = "Moderate";
    overallColor = "#e2b659";
  } else {
    overallTier = "Low";
    overallColor = "#64b5a6";
  }

  let summary: string;
  if (floodSubMode === "rise" && inundatedAtWaterLevel) {
    summary = `Submerged by ~${inundationDepthMeters.toFixed(1)} m under +${clampFloodDepth(
      waterLevelMeters
    ).toFixed(1)} m water rise`;
  } else if (rainfallAdvisory && (rainfallAdvisory.tier === "red" || rainfallAdvisory.tier === "orange")) {
    summary = `Active PAGASA ${rainfallAdvisory.shortLabel} rainfall advisory — watch local drainage`;
  } else if (coastalSurgeFlag) {
    summary = "Tidal coastal flat (≤ 3 m elevation within 1.5 km of shore)";
  } else if (terrainSusceptibility.tier === "high") {
    summary = "Confined valley / low-lying basin — surrounding terrain drains inward";
  } else if (terrainSusceptibility.tier === "medium") {
    summary = "Moderate topographic depression — localized pooling possible in heavy rain";
  } else {
    summary = "No major topographic basin or tidal surge exposure in 30 m DEM";
  }

  return {
    overallTier,
    overallColor,
    terrainSusceptibility,
    inundatedAtWaterLevel,
    inundationDepthMeters,
    coastalSurgeFlag,
    rainfallAdvisory,
    summary,
  };
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

/**
 * Shallow cyan -> cobalt -> dark indigo depth ramp for inundation simulation.
 */
function shadeWaterDepthRgba(
  depthMeters: number,
  maxDepthMeters: number,
  out: Uint8Array,
  offset: number
): void {
  const norm = Math.max(0, Math.min(1, depthMeters / Math.max(1.5, Math.min(8, maxDepthMeters))));
  let r: number;
  let g: number;
  let b: number;
  let a: number;

  if (norm < 0.35) {
    const t = norm / 0.35;
    r = lerpChannel(76, 36, t);
    g = lerpChannel(214, 152, t);
    b = lerpChannel(236, 232, t);
    a = lerpChannel(132, 178, t);
  } else if (norm < 0.72) {
    const t = (norm - 0.35) / 0.37;
    r = lerpChannel(36, 30, t);
    g = lerpChannel(152, 84, t);
    b = lerpChannel(232, 206, t);
    a = lerpChannel(178, 212, t);
  } else {
    const t = (norm - 0.72) / 0.28;
    r = lerpChannel(30, 26, t);
    g = lerpChannel(84, 38, t);
    b = lerpChannel(206, 136, t);
    a = lerpChannel(212, 232, t);
  }

  out[offset] = r;
  out[offset + 1] = g;
  out[offset + 2] = b;
  out[offset + 3] = a;
}

function renderFloodRiseTileRgba(
  grid: Float32Array,
  w: number,
  h: number,
  waterLevelMeters: number
): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  const waterLevel = clampFloodDepth(waterLevelMeters);
  if (waterLevel <= 0) return rgba;

  const n = w * h;
  for (let i = 0; i < n; i++) {
    const elev = grid[i];
    if (elev <= -0.5 || elev > waterLevel) continue;
    const depth = Math.max(0.05, waterLevel - Math.max(0, elev));
    shadeWaterDepthRgba(depth, waterLevel, rgba, i * 4);
  }
  return rgba;
}

function renderFloodSusceptibilityTileRgba(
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
    const dyMeters = Math.max(1, ((py < hMax ? py + 1 : hMax) - (py > 0 ? py - 1 : 0)) * pixelMeters);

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

      const valleyDepth = computeMultiScaleValleyDepth(grid, w, h, px, py);
      const { tier } = computeFloodSusceptibilityScore(elev, slopePercent, valleyDepth);

      if (tier === "none") continue;
      const o = idx * 4;
      if (tier === "high") {
        // Crimson
        rgba[o] = 220;
        rgba[o + 1] = 48;
        rgba[o + 2] = 48;
        rgba[o + 3] = 184;
      } else if (tier === "medium") {
        // Orange-red
        rgba[o] = 234;
        rgba[o + 1] = 104;
        rgba[o + 2] = 36;
        rgba[o + 3] = 144;
      } else {
        // Warm amber
        rgba[o] = 217;
        rgba[o + 1] = 160;
        rgba[o + 2] = 46;
        rgba[o + 3] = 92;
      }
    }
  }

  return rgba;
}

export function registerFloodOverlayProtocol(maplibregl: typeof MapLibreGL): void {
  if (isFloodProtocolRegistered) return;
  isFloodProtocolRegistered = true;

  maplibregl.addProtocol(FLOOD_AWARE_PROTOCOL, async (params, abortController) => {
    const match = params.url.match(
      /flood-aware:\/\/(rise|susceptibility)\/(\d+)\/(\d+)\/(\d+)\/(\d+)/
    );
    if (!match) {
      throw new Error(`Invalid flood-aware URL: ${params.url}`);
    }

    const mode = match[1] as FloodSubMode;
    const depthDeci = Number.parseInt(match[2], 10);
    const z = Number.parseInt(match[3], 10);
    const x = Number.parseInt(match[4], 10);
    const y = Number.parseInt(match[5], 10);

    const cacheKey = `${mode}/${depthDeci}/${z}/${x}/${y}`;
    const cached = floodPngCache.get(cacheKey);
    if (cached) {
      floodPngCache.delete(cacheKey);
      floodPngCache.set(cacheKey, cached);
      return { data: cached.slice(0) };
    }

    const tile = await fetchDecodedDemTile(z, x, y, abortController.signal);
    const rgba =
      mode === "rise"
        ? renderFloodRiseTileRgba(
            tile.analysisElevations,
            tile.width,
            tile.height,
            depthDeci / 10
          )
        : renderFloodSusceptibilityTileRgba(
            tile.analysisElevations,
            tile.width,
            tile.height,
            z,
            y
          );

    const pngBuffer = encodeRgbaPng(rgba, tile.width, tile.height);
    if (floodPngCache.size >= MAX_FLOOD_PNG_CACHE) {
      const oldestKey = floodPngCache.keys().next().value;
      if (oldestKey !== undefined) floodPngCache.delete(oldestKey);
    }
    floodPngCache.set(cacheKey, pngBuffer);
    return { data: pngBuffer.slice(0) };
  });
}

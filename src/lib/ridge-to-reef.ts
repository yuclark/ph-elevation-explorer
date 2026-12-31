import type { Feature, FeatureCollection } from "geojson";
import { haversineDistanceKm } from "./geo-math";
import type { PsgcIndex } from "./psgc-boundaries";
import {
  fetchDecodedDemTile,
  lngLatToTilePixel,
} from "./smooth-terrarium";

export interface TransectSamplePoint {
  lng: number;
  lat: number;
  distanceMeters: number;
  elevationMeters: number;
  slopePercent: number;
}

export interface CrossedMunicipality {
  code: string;
  name: string;
  provinceName: string;
  distanceMeters: number;
}

export interface RidgeToReefProfile {
  kind: "ridge-to-reef" | "custom-path";
  title: string;
  start: [number, number];
  end: [number, number];
  totalDistanceMeters: number;
  bearingDeg: number;
  startElevationMeters: number;
  endElevationMeters: number;
  maxElevationMeters: number;
  minElevationMeters: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  avgSlopePercent: number;
  maxSlopePercent: number;
  samples: TransectSamplePoint[];
  crossedMunicipalities: CrossedMunicipality[];
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Compute initial compass bearing (0-360°) from start [lng, lat] to end [lng, lat].
 */
export function computeBearingDeg(start: [number, number], end: [number, number]): number {
  const [lng1, lat1] = start;
  const [lng2, lat2] = end;
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLambda = (lng2 - lng1) * DEG_TO_RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/**
 * Generate evenly spaced sample coordinates along a polyline of [lng, lat] waypoints.
 */
export function interpolatePolylineWaypoints(
  waypoints: readonly [number, number][],
  sampleCount = 48
): Array<{ lng: number; lat: number; distanceMeters: number }> {
  if (waypoints.length < 2) {
    if (waypoints.length === 1) {
      return [{ lng: waypoints[0][0], lat: waypoints[0][1], distanceMeters: 0 }];
    }
    return [];
  }

  const clampedSamples = Math.max(2, Math.min(128, Math.round(sampleCount)));
  const cumDist: number[] = [0];
  for (let i = 1; i < waypoints.length; i++) {
    const seg =
      haversineDistanceKm(...waypoints[i - 1], ...waypoints[i]) * 1000;
    cumDist.push(cumDist[i - 1] + seg);
  }

  const totalDist = cumDist[cumDist.length - 1];
  if (totalDist <= 0.01) {
    return [{ lng: waypoints[0][0], lat: waypoints[0][1], distanceMeters: 0 }];
  }

  const out: Array<{ lng: number; lat: number; distanceMeters: number }> = [];
  let segIdx = 0;

  for (let i = 0; i < clampedSamples; i++) {
    const targetDist = (totalDist * i) / (clampedSamples - 1);
    while (segIdx < cumDist.length - 2 && cumDist[segIdx + 1] < targetDist) {
      segIdx += 1;
    }
    const segStart = cumDist[segIdx];
    const segEnd = cumDist[segIdx + 1];
    const span = Math.max(1e-6, segEnd - segStart);
    const t = Math.max(0, Math.min(1, (targetDist - segStart) / span));
    const [x0, y0] = waypoints[segIdx];
    const [x1, y1] = waypoints[segIdx + 1];
    out.push({
      lng: x0 + (x1 - x0) * t,
      lat: y0 + (y1 - y0) * t,
      distanceMeters: targetDist,
    });
  }

  return out;
}

/**
 * Compute full profile analytics from sampled elevation points.
 */
export function buildProfileFromSamples(options: {
  kind: "ridge-to-reef" | "custom-path";
  title: string;
  rawSamples: Array<{ lng: number; lat: number; distanceMeters: number; elevationMeters: number }>;
  psgcIndex?: PsgcIndex | null;
}): RidgeToReefProfile {
  const { kind, title, rawSamples, psgcIndex } = options;
  if (rawSamples.length === 0) {
    return {
      kind,
      title,
      start: [0, 0],
      end: [0, 0],
      totalDistanceMeters: 0,
      bearingDeg: 0,
      startElevationMeters: 0,
      endElevationMeters: 0,
      maxElevationMeters: 0,
      minElevationMeters: 0,
      elevationGainMeters: 0,
      elevationLossMeters: 0,
      avgSlopePercent: 0,
      maxSlopePercent: 0,
      samples: [],
      crossedMunicipalities: [],
    };
  }

  let maxElev = -Infinity;
  let minElev = Infinity;
  let gain = 0;
  let loss = 0;
  let maxSlope = 0;
  let slopeWeightedSum = 0;
  let slopeDistSum = 0;

  const samples: TransectSamplePoint[] = rawSamples.map((pt, idx) => {
    const elev = Math.max(0, pt.elevationMeters);
    if (elev > maxElev) maxElev = elev;
    if (elev < minElev) minElev = elev;

    let slopePercent = 0;
    if (idx > 0) {
      const prev = rawSamples[idx - 1];
      const prevElev = Math.max(0, prev.elevationMeters);
      const dElev = elev - prevElev;
      const dDist = pt.distanceMeters - prev.distanceMeters;
      if (dElev > 0) gain += dElev;
      else loss += Math.abs(dElev);
      slopePercent = dDist > 0 ? (Math.abs(dElev) / dDist) * 100 : 0;
      if (slopePercent > maxSlope) maxSlope = slopePercent;
      slopeWeightedSum += slopePercent * dDist;
      slopeDistSum += dDist;
    }

    return {
      lng: pt.lng,
      lat: pt.lat,
      distanceMeters: pt.distanceMeters,
      elevationMeters: elev,
      slopePercent,
    };
  });

  const first = samples[0];
  const last = samples[samples.length - 1];
  const totalDistanceMeters = last.distanceMeters;
  const avgSlopePercent = slopeDistSum > 0 ? slopeWeightedSum / slopeDistSum : 0;

  const crossedMunicipalities = psgcIndex
    ? findCrossedMunicipalities(samples, psgcIndex)
    : [];

  return {
    kind,
    title,
    start: [first.lng, first.lat],
    end: [last.lng, last.lat],
    totalDistanceMeters,
    bearingDeg: computeBearingDeg([first.lng, first.lat], [last.lng, last.lat]),
    startElevationMeters: first.elevationMeters,
    endElevationMeters: last.elevationMeters,
    maxElevationMeters: maxElev,
    minElevationMeters: minElev,
    elevationGainMeters: gain,
    elevationLossMeters: loss,
    avgSlopePercent,
    maxSlopePercent: maxSlope,
    samples,
    crossedMunicipalities,
  };
}

/**
 * Identify ordered municipalities/cities crossed along a transect using PSGC bounding boxes.
 */
export function findCrossedMunicipalities(
  samples: readonly TransectSamplePoint[],
  psgcIndex: PsgcIndex,
  maxCount = 8
): CrossedMunicipality[] {
  const provByCode = new Map<string, string>();
  for (const prov of psgcIndex.provdists) {
    provByCode.set(prov.code, prov.name);
  }

  const seen = new Set<string>();
  const crossed: CrossedMunicipality[] = [];

  for (const sample of samples) {
    let bestCode: string | null = null;
    let bestName = "";
    let bestProv = "";
    let bestArea = Infinity;

    for (const muni of psgcIndex.municities) {
      const [w, s, e, n] = muni.bbox;
      if (sample.lng >= w && sample.lng <= e && sample.lat >= s && sample.lat <= n) {
        const bboxArea = Math.max(1e-6, (e - w) * (n - s));
        if (bboxArea < bestArea) {
          bestArea = bboxArea;
          bestCode = muni.code;
          bestName = muni.name;
          bestProv = provByCode.get(muni.provCode) ?? "";
        }
      }
    }

    if (bestCode && !seen.has(bestCode)) {
      seen.add(bestCode);
      crossed.push({
        code: bestCode,
        name: bestName,
        provinceName: bestProv,
        distanceMeters: sample.distanceMeters,
      });
      if (crossed.length >= maxCount) break;
    }
  }

  return crossed;
}

/**
 * Choose a DEM tile zoom level that balances speed (<=6 tiles) and resolution along a transect.
 */
export function chooseProfileDemZoom(totalDistanceMeters: number): number {
  if (totalDistanceMeters <= 12_000) return 12;
  if (totalDistanceMeters <= 45_000) return 11;
  if (totalDistanceMeters <= 140_000) return 10;
  return 9;
}

/**
 * Sample true DEM elevations along waypoints by batch-fetching unique Terrarium tiles.
 */
export async function computeRidgeToReefProfile(options: {
  kind: "ridge-to-reef" | "custom-path";
  title: string;
  waypoints: readonly [number, number][];
  sampleCount?: number;
  psgcIndex?: PsgcIndex | null;
  signal?: AbortSignal;
}): Promise<RidgeToReefProfile> {
  const { kind, title, waypoints, sampleCount = 56, psgcIndex, signal } = options;
  let pts = interpolatePolylineWaypoints(waypoints, sampleCount);
  if (pts.length === 0) {
    return buildProfileFromSamples({ kind, title, rawSamples: [], psgcIndex });
  }

  const totalDistanceMeters = pts[pts.length - 1].distanceMeters;
  const z = chooseProfileDemZoom(totalDistanceMeters);
  // Stay at least two DEM pixels apart to avoid spikes from repeated pixel reads.
  const spacing = 2 * 40_075_017 / (256 * 2 ** z);
  const limit = Math.floor(totalDistanceMeters / spacing) + 1;
  if (limit < pts.length) pts = interpolatePolylineWaypoints(waypoints, limit);

  // Deduplicate tile coordinates needed along the transect
  const tileCoordsMap = new Map<string, { x: number; y: number }>();
  const sampleLookups = pts.map((pt) => {
    const loc = lngLatToTilePixel(pt.lng, pt.lat, z);
    const key = `${z}/${loc.x}/${loc.y}`;
    if (!tileCoordsMap.has(key)) {
      tileCoordsMap.set(key, { x: loc.x, y: loc.y });
    }
    return { pt, key, px: loc.px, py: loc.py };
  });

  // Fetch all required DEM tiles in parallel (uses shared LRU tile cache!)
  const tileEntries = Array.from(tileCoordsMap.entries());
  const decodedTiles = new Map<string, Awaited<ReturnType<typeof fetchDecodedDemTile>> | null>();

  await Promise.all(
    tileEntries.map(async ([key, { x, y }]) => {
      decodedTiles.set(key, await fetchDecodedDemTile(z, x, y, signal));
    })
  );

  const rawSamples = sampleLookups.map(({ pt, key, px, py }, idx) => {
    const tile = decodedTiles.get(key);
    if (!tile) throw new Error("Missing terrain data");
    let elev = tile.analysisElevations[py * tile.width + px];
    // Clamp the coastline endpoint of ridge-to-reef to sea level if tiny DEM noise remains
    if (kind === "ridge-to-reef" && idx === sampleLookups.length - 1 && elev < 8) {
      elev = 0;
    }
    return {
      lng: pt.lng,
      lat: pt.lat,
      distanceMeters: pt.distanceMeters,
      elevationMeters: Math.max(0, elev),
    };
  });

  return buildProfileFromSamples({ kind, title, rawSamples, psgcIndex });
}

/**
 * Build MapLibre GeoJSON for the Ridge-to-Reef transect line, endpoints, and scrubbed cursor marker.
 */
export function buildTransectGeoJson(
  profile: RidgeToReefProfile | null,
  activeSampleIndex: number | null
): FeatureCollection {
  if (!profile || profile.samples.length < 2) {
    return { type: "FeatureCollection", features: [] };
  }

  const features: Feature[] = [
    {
      type: "Feature",
      properties: { kind: "transect-line" },
      geometry: {
        type: "LineString",
        coordinates: profile.samples.map((s) => [s.lng, s.lat]),
      },
    },
    {
      type: "Feature",
      properties: { kind: "transect-start" },
      geometry: {
        type: "Point",
        coordinates: profile.start,
      },
    },
    {
      type: "Feature",
      properties: { kind: "transect-end" },
      geometry: {
        type: "Point",
        coordinates: profile.end,
      },
    },
  ];

  if (
    activeSampleIndex !== null &&
    activeSampleIndex >= 0 &&
    activeSampleIndex < profile.samples.length
  ) {
    const active = profile.samples[activeSampleIndex];
    features.push({
      type: "Feature",
      properties: { kind: "transect-cursor" },
      geometry: {
        type: "Point",
        coordinates: [active.lng, active.lat],
      },
    });
  }

  return { type: "FeatureCollection", features };
}

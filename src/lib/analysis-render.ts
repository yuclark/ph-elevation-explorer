import { computeMultiScaleValleyDepth, getPixelMetersAtTile } from "./dem-math";

export const FLOOD_MIN_DEPTH_M = 0;
export const FLOOD_MAX_DEPTH_M = 15;
export const DEFAULT_FLOOD_DEPTH_M = 1.5;

export const LAPSE_RATE_C_PER_KM = 6.5;
export const DEFAULT_BASELINE_TEMP_C = 31.5;
export const DEFAULT_BASELINE_ELEV_M = 12;

export type FloodSusceptibilityTier = "none" | "low" | "medium" | "high";

export interface FloodSusceptibilityResult {
  score: number;
  tier: FloodSusceptibilityTier;
}

export function clampFloodDepth(depthMeters: number): number {
  if (!Number.isFinite(depthMeters)) return DEFAULT_FLOOD_DEPTH_M;
  const clamped = Math.max(FLOOD_MIN_DEPTH_M, Math.min(FLOOD_MAX_DEPTH_M, depthMeters));
  return Math.round(clamped * 10) / 10;
}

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

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function shadeWaterDepthRgba(
  depthMeters: number,
  maxDepthMeters: number,
  out: Uint8ClampedArray,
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

export function renderFloodRiseTileRgba(
  grid: Float32Array,
  w: number,
  h: number,
  waterLevelMeters: number
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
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

export function renderFloodSusceptibilityTileRgba(
  grid: Float32Array,
  w: number,
  h: number,
  z: number,
  y: number
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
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

      const valleyDepth = computeMultiScaleValleyDepth(grid, w, h, px, py);
      const { tier } = computeFloodSusceptibilityScore(elev, slopePercent, valleyDepth);

      if (tier === "none") continue;
      const o = idx * 4;
      if (tier === "high") {
        rgba[o] = 220;
        rgba[o + 1] = 48;
        rgba[o + 2] = 48;
        rgba[o + 3] = 184;
      } else if (tier === "medium") {
        rgba[o] = 234;
        rgba[o + 1] = 104;
        rgba[o + 2] = 36;
        rgba[o + 3] = 144;
      } else {
        rgba[o] = 217;
        rgba[o + 1] = 160;
        rgba[o + 2] = 46;
        rgba[o + 3] = 92;
      }
    }
  }

  return rgba;
}

export function computeTerrainAdjustedTempC(
  baseTempC: number,
  baseElevationM: number,
  targetElevationM: number
): number {
  const bTemp = Number.isFinite(baseTempC) ? baseTempC : DEFAULT_BASELINE_TEMP_C;
  const bElev = Number.isFinite(baseElevationM) ? Math.max(0, baseElevationM) : 0;
  const tElev = Number.isFinite(targetElevationM) ? Math.max(0, targetElevationM) : 0;
  return bTemp - ((tElev - bElev) / 1000) * LAPSE_RATE_C_PER_KM;
}

interface ThermalStop {
  tempC: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

const THERMAL_STOPS: readonly ThermalStop[] = [
  { tempC: 14, r: 54, g: 112, b: 176, a: 148 },
  { tempC: 20, r: 74, g: 162, b: 158, a: 144 },
  { tempC: 25, r: 126, g: 178, b: 114, a: 138 },
  { tempC: 29, r: 222, g: 184, b: 84, a: 150 },
  { tempC: 33, r: 232, g: 132, b: 58, a: 168 },
  { tempC: 37, r: 220, g: 76, b: 54, a: 186 },
  { tempC: 42, r: 178, g: 34, b: 68, a: 204 },
];

function sampleThermalRgba(tempC: number, out: Uint8ClampedArray, offset: number): void {
  const first = THERMAL_STOPS[0];
  const last = THERMAL_STOPS[THERMAL_STOPS.length - 1];
  if (tempC <= first.tempC) {
    out[offset] = first.r;
    out[offset + 1] = first.g;
    out[offset + 2] = first.b;
    out[offset + 3] = first.a;
    return;
  }
  if (tempC >= last.tempC) {
    out[offset] = last.r;
    out[offset + 1] = last.g;
    out[offset + 2] = last.b;
    out[offset + 3] = last.a;
    return;
  }

  for (let i = 0; i < THERMAL_STOPS.length - 1; i++) {
    const s0 = THERMAL_STOPS[i];
    const s1 = THERMAL_STOPS[i + 1];
    if (tempC >= s0.tempC && tempC <= s1.tempC) {
      const t = (tempC - s0.tempC) / (s1.tempC - s0.tempC);
      out[offset] = Math.round(s0.r + (s1.r - s0.r) * t);
      out[offset + 1] = Math.round(s0.g + (s1.g - s0.g) * t);
      out[offset + 2] = Math.round(s0.b + (s1.b - s0.b) * t);
      out[offset + 3] = Math.round(s0.a + (s1.a - s0.a) * t);
      return;
    }
  }
}

export function renderUrbanHeatTileRgba(
  grid: Float32Array,
  w: number,
  h: number,
  baseTempC: number,
  baseElevM: number
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  const n = w * h;

  for (let i = 0; i < n; i++) {
    const elev = grid[i];
    if (elev <= -0.5) continue;
    const localTemp = computeTerrainAdjustedTempC(baseTempC, baseElevM, elev);
    sampleThermalRgba(localTemp, rgba, i * 4);
  }
  return rgba;
}

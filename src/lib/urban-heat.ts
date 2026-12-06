import type * as MapLibreGL from "maplibre-gl";
import type { TemperatureUnit } from "./ph-presets";
import { encodeRgbaPng, fetchDecodedDemTile } from "./smooth-terrarium";

export const URBAN_HEAT_PROTOCOL = "urban-heat";
export const LAPSE_RATE_C_PER_KM = 6.5;
export const DEFAULT_BASELINE_TEMP_C = 31.5;
export const DEFAULT_BASELINE_ELEV_M = 12;

export type PagasaHeatTier =
  | "comfortable"
  | "caution"
  | "extreme-caution"
  | "danger"
  | "extreme-danger";

export interface PagasaHeatCategory {
  tier: PagasaHeatTier;
  label: string;
  rangeLabelC: string;
  color: string;
  advisory: string;
}

const MAX_HEAT_PNG_CACHE = 120;
const heatPngCache = new Map<string, ArrayBuffer>();
let isHeatProtocolRegistered = false;

export function celsiusToFahrenheit(tempC: number): number {
  return (tempC * 9) / 5 + 32;
}

export function formatTemperature(
  tempC: number,
  unit: TemperatureUnit,
  decimals = 1
): string {
  if (!Number.isFinite(tempC)) return "—";
  const value = unit === "f" ? celsiusToFahrenheit(tempC) : tempC;
  return `${value.toFixed(decimals)}°${unit === "f" ? "F" : "C"}`;
}

/**
 * Standard NOAA / PAGASA Heat Index (Rothfusz regression + low/high humidity
 * adjustments, with Steadman fallback below 80°F / 26.7°C).
 */
export function computeHeatIndexC(tempC: number, relativeHumidity: number): number {
  if (!Number.isFinite(tempC)) return 0;
  const rh = Number.isFinite(relativeHumidity)
    ? Math.max(0, Math.min(100, relativeHumidity))
    : 50;

  const tF = celsiusToFahrenheit(tempC);

  // Steadman simple approximation first
  const simpleHiF = 0.5 * (tF + 61.0 + (tF - 68.0) * 1.2 + rh * 0.094);
  if ((simpleHiF + tF) * 0.5 < 80) {
    return ((simpleHiF - 32) * 5) / 9;
  }

  // Full Rothfusz regression
  let hiF =
    -42.379 +
    2.04901523 * tF +
    10.14333127 * rh -
    0.22475541 * tF * rh -
    0.00683783 * tF * tF -
    0.05481717 * rh * rh +
    0.00122874 * tF * tF * rh +
    0.00085282 * tF * rh * rh -
    0.00000199 * tF * tF * rh * rh;

  // Low-humidity adjustment
  if (rh < 13 && tF >= 80 && tF <= 112) {
    const adj = ((13 - rh) / 4) * Math.sqrt(Math.max(0, (17 - Math.abs(tF - 95)) / 17));
    hiF -= adj;
  }

  // High-humidity adjustment
  if (rh > 85 && tF >= 80 && tF <= 87) {
    const adj = ((rh - 85) / 10) * ((87 - tF) / 5);
    hiF += adj;
  }

  return ((hiF - 32) * 5) / 9;
}

/**
 * Official PAGASA Heat Index danger classification:
 * - < 27°C: Comfortable
 * - 27–32°C (< 33°C): Caution
 * - 33–41°C (< 42°C): Extreme Caution
 * - 42–51°C (< 52°C): Danger
 * - >= 52°C: Extreme Danger
 */
export function classifyPagasaHeatIndex(heatIndexC: number): PagasaHeatCategory {
  const hi = Number.isFinite(heatIndexC) ? heatIndexC : 26;

  if (hi >= 52) {
    return {
      tier: "extreme-danger",
      label: "Extreme Danger",
      rangeLabelC: "≥ 52°C",
      color: "#c0264c",
      advisory: "Heat stroke is imminent — avoid outdoor exposure",
    };
  }
  if (hi >= 42) {
    return {
      tier: "danger",
      label: "Danger",
      rangeLabelC: "42–51°C",
      color: "#df4f3a",
      advisory: "Heat cramps & exhaustion likely; heat stroke probable",
    };
  }
  if (hi >= 33) {
    return {
      tier: "extreme-caution",
      label: "Extreme Caution",
      rangeLabelC: "33–41°C",
      color: "#e5823c",
      advisory: "Heat cramps & exhaustion possible with prolonged activity",
    };
  }
  if (hi >= 27) {
    return {
      tier: "caution",
      label: "Caution",
      rangeLabelC: "27–32°C",
      color: "#e2b659",
      advisory: "Fatigue possible with prolonged sun exposure",
    };
  }
  return {
    tier: "comfortable",
    label: "Comfortable",
    rangeLabelC: "< 27°C",
    color: "#64b5a6",
    advisory: "Thermally comfortable conditions",
  };
}

/**
 * Environmental lapse-rate adjustment (-6.5°C per 1,000m elevation gain)
 * relative to a live baseline temperature & elevation.
 */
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

export function buildUrbanHeatTileUrl(
  baseTempC: number,
  baseElevationM: number
): string {
  const clampedTemp = Math.max(5, Math.min(55, Number.isFinite(baseTempC) ? baseTempC : DEFAULT_BASELINE_TEMP_C));
  const clampedElev = Math.max(0, Math.min(3200, Number.isFinite(baseElevationM) ? baseElevationM : DEFAULT_BASELINE_ELEV_M));
  const tempDeci = Math.round(clampedTemp * 10);
  const elevInt = Math.round(clampedElev);
  return `${URBAN_HEAT_PROTOCOL}://t${tempDeci}/e${elevInt}/{z}/{x}/{y}`;
}

interface ThermalStop {
  tempC: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

const THERMAL_STOPS: readonly ThermalStop[] = [
  { tempC: 14, r: 54, g: 112, b: 176, a: 148 }, // Cool highland indigo-blue
  { tempC: 20, r: 74, g: 162, b: 158, a: 144 }, // Temperate mountain teal
  { tempC: 25, r: 126, g: 178, b: 114, a: 138 }, // Pleasant sage
  { tempC: 29, r: 222, g: 184, b: 84, a: 150 },  // Warm ochre
  { tempC: 33, r: 232, g: 132, b: 58, a: 168 },  // Hot orange
  { tempC: 37, r: 220, g: 76, b: 54, a: 186 },   // Danger coral-red
  { tempC: 42, r: 178, g: 34, b: 68, a: 204 },   // Extreme crimson
];

function sampleThermalRgba(tempC: number, out: Uint8Array, offset: number): void {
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

function renderUrbanHeatTileRgba(
  grid: Float32Array,
  w: number,
  h: number,
  baseTempC: number,
  baseElevM: number
): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  const n = w * h;

  for (let i = 0; i < n; i++) {
    const elev = grid[i];
    if (elev <= -0.5) continue;
    const localTemp = computeTerrainAdjustedTempC(baseTempC, baseElevM, elev);
    sampleThermalRgba(localTemp, rgba, i * 4);
  }
  return rgba;
}

export function registerUrbanHeatProtocol(maplibregl: typeof MapLibreGL): void {
  if (isHeatProtocolRegistered) return;
  isHeatProtocolRegistered = true;

  maplibregl.addProtocol(URBAN_HEAT_PROTOCOL, async (params, abortController) => {
    const match = params.url.match(
      /urban-heat:\/\/t(-?\d+)\/e(\d+)\/(\d+)\/(\d+)\/(\d+)/
    );
    if (!match) {
      throw new Error(`Invalid urban-heat URL: ${params.url}`);
    }

    const tempDeci = Number.parseInt(match[1], 10);
    const baseElevM = Number.parseInt(match[2], 10);
    const z = Number.parseInt(match[3], 10);
    const x = Number.parseInt(match[4], 10);
    const y = Number.parseInt(match[5], 10);

    const cacheKey = `${tempDeci}/${baseElevM}/${z}/${x}/${y}`;
    const cached = heatPngCache.get(cacheKey);
    if (cached) {
      heatPngCache.delete(cacheKey);
      heatPngCache.set(cacheKey, cached);
      return { data: cached.slice(0) };
    }

    const tile = await fetchDecodedDemTile(z, x, y, abortController.signal);
    const rgba = renderUrbanHeatTileRgba(
      tile.analysisElevations,
      tile.width,
      tile.height,
      tempDeci / 10,
      baseElevM
    );
    const pngBuffer = encodeRgbaPng(rgba, tile.width, tile.height);

    if (heatPngCache.size >= MAX_HEAT_PNG_CACHE) {
      const oldestKey = heatPngCache.keys().next().value;
      if (oldestKey !== undefined) heatPngCache.delete(oldestKey);
    }
    heatPngCache.set(cacheKey, pngBuffer);
    return { data: pngBuffer.slice(0) };
  });
}

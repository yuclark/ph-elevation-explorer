import type * as MapLibreGL from "maplibre-gl";
import type { CoastDistanceResult } from "./coast-distance";
import type { FloodSubMode } from "./ph-presets";
import {
  clampFloodDepth,
  computeFloodSusceptibilityScore,
  computeInundationDepth,
  DEFAULT_FLOOD_DEPTH_M,
  FLOOD_MAX_DEPTH_M,
  FLOOD_MIN_DEPTH_M,
  renderFloodRiseTileRgba,
  renderFloodSusceptibilityTileRgba,
  type FloodSusceptibilityResult,
  type FloodSusceptibilityTier,
} from "./analysis-render";
import { encodeRgbaPng, fetchDecodedDemTile } from "./smooth-terrarium";
import { isDemWorkerSupported, requestFloodTileFromWorker } from "./dem-worker-client";
import type { PagasaRainfallAdvisory, WeatherSnapshot } from "./weather-client";

export type { FloodSusceptibilityResult, FloodSusceptibilityTier };
export {
  clampFloodDepth,
  computeFloodSusceptibilityScore,
  computeInundationDepth,
  DEFAULT_FLOOD_DEPTH_M,
  FLOOD_MAX_DEPTH_M,
  FLOOD_MIN_DEPTH_M,
};

export const FLOOD_AWARE_PROTOCOL = "flood-aware";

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
  } else if (
    rainfallAdvisory &&
    (rainfallAdvisory.tier === "red" || rainfallAdvisory.tier === "orange")
  ) {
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

    if (isDemWorkerSupported()) {
      const data = await requestFloodTileFromWorker(
        mode,
        depthDeci,
        z,
        x,
        y,
        abortController.signal
      );
      return { data };
    }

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

    const pngBuffer = await encodeRgbaPng(rgba, tile.width, tile.height);
    if (floodPngCache.size >= MAX_FLOOD_PNG_CACHE) {
      const oldestKey = floodPngCache.keys().next().value;
      if (oldestKey !== undefined) floodPngCache.delete(oldestKey);
    }
    floodPngCache.set(cacheKey, pngBuffer);
    return { data: pngBuffer.slice(0) };
  });
}

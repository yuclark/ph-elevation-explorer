import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// Resolve extensionless TypeScript relative imports in Node ESM
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidateTs = path.resolve(parentDir, `${specifier}.ts`);
      if (existsSync(candidateTs)) {
        return {
          url: pathToFileURL(candidateTs).href,
          shortCircuit: true,
        };
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  buildWeatherCacheKey,
  classifyPagasaRainfall,
  formatWeatherObservedTime,
  parseOpenMeteoForecastResponse,
} = await import("../src/lib/weather-client.ts");
const {
  classifyPagasaHeatIndex,
  computeHeatIndexC,
  computeTerrainAdjustedTempC,
  formatTemperature,
  LAPSE_RATE_C_PER_KM,
} = await import("../src/lib/urban-heat.ts");
const {
  assessFloodExposure,
  buildFloodOverlayTileUrl,
  clampFloodDepth,
  computeFloodSusceptibilityScore,
  computeInundationDepth,
} = await import("../src/lib/flood-overlay.ts");
const {
  computeDemMetricsAtPixel,
  getPixelMetersAtTile,
  lngLatToTilePixel,
} = await import("../src/lib/smooth-terrarium.ts");
const {
  decodeTerrariumPixels,
  encodeTerrariumRgba,
} = await import("../src/lib/dem-math.ts");
const {
  parseUrlAnalysisState,
  parseUrlLocationState,
  serializeUrlState,
} = await import("../src/lib/url-state.ts");
const {
  buildPhilippinesMapStyle,
  getBuildingsColorExpression,
  LAYER_IDS,
  SOURCE_IDS,
} = await import("../src/lib/map-style.ts");

test("PAGASA Heat Index calculation (Rothfusz + adjustments) and danger tier boundaries", () => {
  // Cool highland conditions (Baguio 19°C, 75% RH) -> Steadman simple formula -> Comfortable (< 27°C)
  const baguioHi = computeHeatIndexC(19, 75);
  assert.ok(baguioHi < 22, `expected < 22°C, got ${baguioHi}`);
  assert.equal(classifyPagasaHeatIndex(baguioHi).tier, "comfortable");

  // Warm Philippine lowland noon (33°C, 65% RH) -> Rothfusz ~41-43°C
  const manilaHotHi = computeHeatIndexC(33, 65);
  assert.ok(manilaHotHi >= 40 && manilaHotHi <= 45, `expected ~42°C, got ${manilaHotHi}`);

  // Extreme dry heat triggers low-humidity adjustment cleanly without NaN
  const dryHotHi = computeHeatIndexC(38, 10);
  assert.ok(Number.isFinite(dryHotHi) && dryHotHi > 33 && dryHotHi < 40);

  // Humid sultry heat triggers high-humidity adjustment cleanly
  const humidWarmHi = computeHeatIndexC(29, 92);
  assert.ok(Number.isFinite(humidWarmHi) && humidWarmHi > 34);

  // Exact PAGASA Heat Index boundary classifications
  assert.equal(classifyPagasaHeatIndex(26.9).tier, "comfortable");
  assert.equal(classifyPagasaHeatIndex(27.0).tier, "caution");
  assert.equal(classifyPagasaHeatIndex(32.9).tier, "caution");
  assert.equal(classifyPagasaHeatIndex(33.0).tier, "extreme-caution");
  assert.equal(classifyPagasaHeatIndex(41.9).tier, "extreme-caution");
  assert.equal(classifyPagasaHeatIndex(42.0).tier, "danger");
  assert.equal(classifyPagasaHeatIndex(51.9).tier, "danger");
  assert.equal(classifyPagasaHeatIndex(52.0).tier, "extreme-danger");
  assert.equal(classifyPagasaHeatIndex(56.0).tier, "extreme-danger");

  // Terrain lapse-rate cooling (-6.5°C per 1,000m)
  const baguioAdjusted = computeTerrainAdjustedTempC(32.0, 10, 1510);
  assert.ok(
    Math.abs(baguioAdjusted - (32.0 - 1.5 * LAPSE_RATE_C_PER_KM)) < 0.01,
    `got ${baguioAdjusted}`
  );

  // Temperature formatting (°C <-> °F)
  assert.equal(formatTemperature(30, "c", 1), "30.0°C");
  assert.equal(formatTemperature(30, "f", 0), "86°F");
});

test("PAGASA Rainfall Advisory tiers and Open-Meteo 24h cumulative/forecast parsing", () => {
  assert.equal(classifyPagasaRainfall(-3).tier, "none");
  assert.equal(classifyPagasaRainfall(0).tier, "none");
  assert.equal(classifyPagasaRainfall(7.4).tier, "none");
  assert.equal(classifyPagasaRainfall(7.5).tier, "yellow");
  assert.equal(classifyPagasaRainfall(14.9).tier, "yellow");
  assert.equal(classifyPagasaRainfall(15.0).tier, "orange");
  assert.equal(classifyPagasaRainfall(29.9).tier, "orange");
  assert.equal(classifyPagasaRainfall(30.0).tier, "red");
  assert.equal(classifyPagasaRainfall(65.0).tier, "red");

  // Cache key rounds nearby points within ~2.7km to same cell
  assert.equal(
    buildWeatherCacheKey(14.599, 120.984),
    buildWeatherCacheKey(14.602, 120.986)
  );

  // Open-Meteo response parsing sums past 24h & next 24h rainfall around current.time
  const snap = parseOpenMeteoForecastResponse(
    {
      latitude: 14.65,
      longitude: 121.1,
      elevation: 18,
      current: {
        time: "2026-12-06T12:00",
        temperature_2m: 28.4,
        relative_humidity_2m: 84,
        apparent_temperature: 33.1,
        precipitation: 18.2,
        rain: 18.2,
        wind_speed_10m: 14.5,
        uv_index: null,
      },
      hourly: {
        time: [
          "2026-12-05T11:00", // outside past 24h window
          "2026-12-05T13:00", // inside past 24h
          "2026-12-06T11:00", // inside past 24h
          "2026-12-06T12:00", // current hour -> past 24h
          "2026-12-06T13:00", // next 24h
          "2026-12-07T12:00", // next 24h
          "2026-12-07T13:00", // outside next 24h window
        ],
        precipitation: [99.0, 10.5, 12.0, 18.2, 8.5, 4.0, 77.0],
        uv_index: [0, 2, 5.5, 6.2, 5.0, 4.0, 0],
      },
    },
    14.65,
    121.1,
    1_700_000_000_000
  );

  assert.equal(snap.rainfallAdvisory.tier, "orange");
  assert.equal(snap.rainfallPast24hMm, 40.7);
  assert.equal(snap.rainfallNext24hMm, 12.5);
  assert.equal(snap.uvIndex, 6.2); // fell back cleanly to nearest hourly UV

  // Observation timestamp formatting in Philippine Time (PHT)
  assert.equal(formatWeatherObservedTime("2026-12-06T00:05"), "12:05 AM PHT");
  assert.equal(formatWeatherObservedTime("2026-12-06T09:30"), "9:30 AM PHT");
  assert.equal(formatWeatherObservedTime("2026-12-06T12:00"), "12:00 PM PHT");
  assert.equal(formatWeatherObservedTime("2026-12-06T15:15"), "3:15 PM PHT");
  assert.equal(formatWeatherObservedTime(""), null);
});

test("DEM flood inundation depth, slope %, and susceptibility clamping edge cases", () => {
  // Depth clamping
  assert.equal(clampFloodDepth(-5), 0);
  assert.equal(clampFloodDepth(99), 15);
  assert.equal(clampFloodDepth(Number.NaN), 1.5);
  assert.equal(buildFloodOverlayTileUrl("rise", 3.0), "flood-aware://rise/30/{z}/{x}/{y}");
  assert.equal(
    buildFloodOverlayTileUrl("susceptibility", 5.0),
    "flood-aware://susceptibility/0/{z}/{x}/{y}"
  );

  // Inundation depth edge cases: sea/negative excluded (<= -0.5), coastal land included
  assert.equal(computeInundationDepth(-10, 5), 0);
  assert.equal(computeInundationDepth(-0.5, 5), 0);
  assert.equal(computeInundationDepth(-0.2, 3), 3);
  assert.equal(computeInundationDepth(0, 3), 3);
  assert.equal(computeInundationDepth(1.2, 3.0), 1.8);
  assert.equal(computeInundationDepth(3.0, 3.0), 0);
  assert.equal(computeInundationDepth(3.1, 3.0), 0);
  assert.equal(computeInundationDepth(1.0, 0), 0);
  assert.equal(computeInundationDepth(Number.NaN, 3.0), 0);

  // Recalibrated topographic basin index:
  // 1. Safe flat urban terrace/plain at 15m (not confined in a valley) -> must NOT flag High/Medium!
  const safeFlatTerrace = computeFloodSusceptibilityScore(15, 0.8, 0.2);
  assert.equal(safeFlatTerrace.tier, "none");
  assert.equal(safeFlatTerrace.score, 0);

  // 2. Slightly raised flat ground at 8m (drains outward) -> none
  const raisedTerrace = computeFloodSusceptibilityScore(8, 0.5, -1.5);
  assert.equal(raisedTerrace.tier, "none");

  // 3. Genuine deep alluvial river valley (e.g. Marikina floor at 14m, flanked by hills -> +14m depth) -> High
  const alluvialBasin = computeFloodSusceptibilityScore(14, 0.6, 14);
  assert.equal(alluvialBasin.tier, "high");
  assert.ok(alluvialBasin.score >= 0.68 && alluvialBasin.score <= 1);

  // 4. Ultra-low coastal tidal flat (<= 1.2m, flat) -> High
  const tidalFlat = computeFloodSusceptibilityScore(1.0, 0.5, 0);
  assert.equal(tidalFlat.tier, "high");

  // 5. Moderate valley depression -> Medium
  const moderateValley = computeFloodSusceptibilityScore(20, 1.2, 6.5);
  assert.equal(moderateValley.tier, "medium");

  // 6. Steep mountain ridge -> None
  const mountainRidge = computeFloodSusceptibilityScore(1400, 28, -12);
  assert.equal(mountainRidge.tier, "none");
  assert.equal(mountainRidge.score, 0);

  // Ocean excluded
  assert.equal(computeFloodSusceptibilityScore(-2, 0, 12).tier, "none");

  // Safe flat subdivision in dry weather -> Low overall exposure
  const drySafeExposure = assessFloodExposure({
    elevationMeters: 15,
    slopePercent: 0.8,
    depressionMeters: 0.2,
    coast: {
      distanceMeters: 4200,
      bearingDeg: 180,
      cardinal: "S",
      nearestPoint: [123.9, 10.3],
      onLand: true,
    },
    weather: null,
    floodSubMode: "susceptibility",
    waterLevelMeters: 1.5,
  });
  assert.equal(drySafeExposure.overallTier, "Low");
  assert.equal(drySafeExposure.coastalSurgeFlag, false);

  // Synthetic DEM tile slope % & depression metric calculation
  const size = 32;
  const z = 12;
  const { y } = lngLatToTilePixel(121.1, 14.65, z, size);
  const pixelMeters = getPixelMetersAtTile(z, y, size);

  // Create uniform 10% ramp along X: dz = 0.10 * pixelMeters per pixel
  const ramp = new Float32Array(size * size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      ramp[py * size + px] = 20 + px * pixelMeters * 0.1;
    }
  }
  const metrics = computeDemMetricsAtPixel(
    { z, x: 0, y, width: size, height: size, elevations: ramp, analysisElevations: ramp },
    16,
    16
  );
  assert.equal(metrics.isWater, false);
  assert.ok(
    Math.abs(metrics.slopePercent - 10) < 0.2,
    `expected ~10% slope, got ${metrics.slopePercent}`
  );

  // Flood exposure combines coastal proximity, water rise, and rainfall cleanly
  const exposure = assessFloodExposure({
    elevationMeters: 2.0,
    slopePercent: 0.8,
    depressionMeters: 3.5,
    coast: {
      distanceMeters: 600,
      bearingDeg: 270,
      cardinal: "W",
      nearestPoint: [120.95, 14.6],
      onLand: true,
    },
    weather: null,
    floodSubMode: "rise",
    waterLevelMeters: 3.0,
  });
  assert.equal(exposure.inundatedAtWaterLevel, true);
  assert.equal(exposure.inundationDepthMeters, 1.0);
  assert.equal(exposure.coastalSurgeFlag, true);
  assert.equal(exposure.overallTier, "High");
});

test("URL state serializes and sanitizes analysis mode, floodMode, and floodDepth", () => {
  // Valid round-trip with place + flood parameters
  const qs = serializeUrlState(
    {
      kind: "place",
      name: "Marikina",
      tier: "city",
      lat: 14.6507,
      lng: 121.1029,
    },
    { mode: "flood", floodMode: "rise", floodDepth: 3.0 }
  );
  const parsedLoc = parseUrlLocationState(`?${qs}`);
  const parsedAnalysis = parseUrlAnalysisState(`?${qs}`);
  assert.equal(parsedLoc?.kind, "place");
  assert.deepEqual(parsedAnalysis, {
    mode: "flood",
    floodMode: "rise",
    floodDepth: 3.0,
  });

  // Susceptibility omits floodDepth cleanly
  const qsSusc = serializeUrlState(null, {
    mode: "flood",
    floodMode: "susceptibility",
    floodDepth: 5.0,
  });
  assert.equal(qsSusc, "mode=flood&floodMode=susceptibility");

  // Heat & Off modes serialize cleanly; unsupported mode falls back to off
  assert.equal(
    serializeUrlState(null, { mode: "heat", floodMode: "rise", floodDepth: 1.5 }),
    "mode=heat"
  );
  assert.equal(
    serializeUrlState(null, { mode: "off", floodMode: "rise", floodDepth: 1.5 }),
    ""
  );
  assert.equal(parseUrlAnalysisState("?mode=walk").mode, "off");

  // Invalid / malicious / out-of-range query params fall back safely
  const sanitized = parseUrlAnalysisState(
    "?mode=<script>&floodMode=../../evil&floodDepth=9999"
  );
  assert.deepEqual(sanitized, {
    mode: "off",
    floodMode: "rise",
    floodDepth: 15.0,
  });

  const negativeDepth = parseUrlAnalysisState("?mode=flood&floodMode=rise&floodDepth=-42");
  assert.deepEqual(negativeDepth, {
    mode: "flood",
    floodMode: "rise",
    floodDepth: 0,
  });

  const nanDepth = parseUrlAnalysisState("?mode=flood&floodMode=rise&floodDepth=abc");
  assert.deepEqual(nanDepth, {
    mode: "flood",
    floodMode: "rise",
    floodDepth: 1.5,
  });
});

test("Analytical overlays sit above hillshade and strictly below boundaries, 3D buildings, and labels", () => {
  const style = buildPhilippinesMapStyle({
    contourTileUrl: "test-contour://{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    clickablePlaces: true,
    analysisMode: "heat",
  });

  const idx = (id: string) => style.layers.findIndex((l) => l.id === id);
  const hillshadeIdx = idx(LAYER_IDS.hillshade);
  const floodIdx = idx(LAYER_IDS.floodOverlay);
  const heatIdx = idx(LAYER_IDS.urbanHeatOverlay);
  const adminIdx = idx(LAYER_IDS.adminBoundariesSubtle);
  const bgyIdx = idx(LAYER_IDS.officialBarangayBorders);
  const bldgIdx = idx(LAYER_IDS.buildings3d);
  const contourLblIdx = idx(LAYER_IDS.contourLabels);
  const cityLblIdx = idx(LAYER_IDS.placeLabelsCity);

  assert.ok(hillshadeIdx >= 0);
  assert.ok(floodIdx > hillshadeIdx);
  assert.ok(heatIdx > hillshadeIdx);

  assert.ok(heatIdx < adminIdx, "analytical overlays must sit below admin boundaries");
  assert.ok(heatIdx < bgyIdx, "analytical overlays must sit below PSGC barangay borders");
  assert.ok(heatIdx < bldgIdx, "analytical overlays must sit below 3D buildings");
  assert.ok(heatIdx < contourLblIdx, "analytical overlays must sit below contour labels");
  assert.ok(heatIdx < cityLblIdx, "analytical overlays must sit below place labels");

  // Mutual exclusivity check when heat mode is active
  const layerById = new Map(style.layers.map((l) => [l.id, l]));
  assert.equal(layerById.get(LAYER_IDS.urbanHeatOverlay)?.layout?.visibility, "visible");
  assert.equal(layerById.get(LAYER_IDS.floodOverlay)?.layout?.visibility, "none");

  // 3D buildings preserve authentic basemap palette (no stylized height-based heat tint)
  const buildingsLayer = layerById.get(LAYER_IDS.buildings3d) as
    | { paint?: Record<string, unknown> }
    | undefined;
  assert.deepEqual(
    buildingsLayer?.paint?.["fill-extrusion-color"],
    getBuildingsColorExpression("dark-topo")
  );
});

test("DEM RGBA round-trip encoding and archipelago source bounds prevent out-of-region tile work", () => {
  // Terrarium RGBA encoding preserves elevation precision and sets opaque alpha for ImageBitmap transfer
  const sampleElevs = new Float32Array([0, 12.5, 420.25, 2954, -15.5]);
  const rgba = encodeTerrariumRgba(sampleElevs);
  assert.equal(rgba.length, sampleElevs.length * 4);
  for (let i = 0; i < sampleElevs.length; i++) {
    assert.equal(rgba[i * 4 + 3], 255);
  }
  const decoded = decodeTerrariumPixels(rgba, 4, sampleElevs.length);
  for (let i = 0; i < sampleElevs.length; i++) {
    assert.ok(
      Math.abs(decoded[i] - sampleElevs[i]) < 0.02,
      `expected ${sampleElevs[i]}, got ${decoded[i]}`
    );
  }

  // DEM, contour, and analytical sources constrain tile fetching to the Philippine archipelago bounds
  const style = buildPhilippinesMapStyle({
    contourTileUrl: "ph-contour://{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    clickablePlaces: true,
  });

  const boundedSources = [
    SOURCE_IDS.terrainDem,
    SOURCE_IDS.hillshadeDem,
    SOURCE_IDS.contours,
    SOURCE_IDS.floodOverlay,
    SOURCE_IDS.urbanHeatOverlay,
  ];
  for (const id of boundedSources) {
    const src = style.sources[id] as { bounds?: number[] } | undefined;
    assert.ok(Array.isArray(src?.bounds) && src.bounds.length === 4, `${id} must set bounds`);
    assert.ok(src.bounds[0] <= 115.5 && src.bounds[2] >= 127.5, `${id} longitude bounds`);
    assert.ok(src.bounds[1] <= 4.2 && src.bounds[3] >= 21.5, `${id} latitude bounds`);
  }
});

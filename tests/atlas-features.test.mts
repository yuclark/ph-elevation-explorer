import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// Resolve extensionless TypeScript relative imports (e.g. "./ph-presets") in Node ESM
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
  buildMeasurementGeoJson,
  computeGeoJsonAreaSqKm,
  computePolygonAreaSqMeters,
  computePolylineDistanceMeters,
  formatArea,
  formatDistance,
  summarizeMeasurement,
} = await import("../src/lib/measure-math.ts");
const {
  buildProfileFromSamples,
  buildTransectGeoJson,
  chooseProfileDemZoom,
  computeBearingDeg,
  interpolatePolylineWaypoints,
} = await import("../src/lib/ridge-to-reef.ts");
const {
  CURATED_DESTINATIONS,
  EXPLORE_COLLECTIONS,
  getDestinationById,
  GUIDED_TOURS,
} = await import("../src/lib/explore-collections.ts");
const { PH_MAX_BOUNDS } = await import("../src/lib/ph-presets.ts");
const { t, TRANSLATIONS } = await import("../src/lib/i18n.ts");
const { ATLAS_METHODOLOGIES } = await import("../src/lib/methodology.ts");
const { slugifyFilename } = await import("../src/lib/map-export.ts");
const { interiorGrid } = await import("../src/lib/area-report.ts");

test("local statistics exclude polygon holes and gaps between islands", () => {
  const ring = (a: number, b: number) => [[a,a],[b,a],[b,b],[a,b],[a,a]];
  const points = interiorGrid({
    bounds: [[0,0],[8,8]],
    geometry: { type: "MultiPolygon", coordinates: [[ring(0,4),ring(1,3)],[ring(6,8)]] },
  });
  assert.equal(points.length, 16);
  assert.ok(points.every(([x,y]) => x < 4 && y < 4 || x > 6 && y > 6));
});

test("measure-math computes accurate geodesic distances and spherical polygon areas", () => {
  // ~1 degree latitude along equator/PH ≈ 111.2 km
  const line = computePolylineDistanceMeters([
    [121.0, 14.0],
    [121.0, 15.0],
  ]);
  assert.equal(line.segmentMeters.length, 1);
  assert.ok(line.totalMeters > 110_500 && line.totalMeters < 112_000, `got ${line.totalMeters}`);

  // 0.1° x 0.1° box near Manila (lat 14.6°N) ≈ 11.12 km * 10.76 km ≈ 119.6 km²
  const box: [number, number][] = [
    [121.0, 14.55],
    [121.1, 14.55],
    [121.1, 14.65],
    [121.0, 14.65],
  ];
  const areaSqM = computePolygonAreaSqMeters(box);
  const areaSqKm = areaSqM / 1_000_000;
  assert.ok(areaSqKm > 117 && areaSqKm < 122, `got ${areaSqKm} km²`);

  // GeoJSON polygon with an inner hole subtracts hole area
  const withHole = computeGeoJsonAreaSqKm({
    type: "Polygon",
    coordinates: [
      [...box, box[0]],
      [
        [121.025, 14.575],
        [121.075, 14.575],
        [121.075, 14.625],
        [121.025, 14.625],
        [121.025, 14.575],
      ],
    ],
  });
  assert.ok(withHole !== null);
  assert.ok(withHole > 87 && withHole < 93, `expected ~75% of 120 km², got ${withHole}`);

  const summary = summarizeMeasurement(box, "area");
  assert.equal(summary.pointCount, 4);
  assert.ok(summary.perimeterMeters > summary.totalDistanceMeters);

  const geojson = buildMeasurementGeoJson(box, "area");
  assert.equal(geojson.features.filter((f) => f.properties?.kind === "measure-fill").length, 1);
  assert.equal(geojson.features.filter((f) => f.properties?.kind === "measure-vertex").length, 4);

  assert.equal(formatDistance(850, "m"), "850 m");
  assert.equal(formatDistance(12_450, "m"), "12.45 km");
  assert.equal(formatDistance(1_609.344, "ft"), "1.00 mi");
  assert.equal(formatArea(250_000, "m"), "25.0 ha");
  assert.equal(formatArea(2_500_000, "m"), "2.50 km²");
});

test("ridge-to-reef interpolates transects, computes slopes/gain/loss, and matches crossed PSGC municipalities", () => {
  const waypoints: [number, number][] = [
    [123.6856, 13.2572], // Mayon summit
    [123.78, 13.18], // Albay Gulf coast
  ];
  const bearing = computeBearingDeg(waypoints[0], waypoints[1]);
  assert.ok(bearing > 120 && bearing < 150, `expected SE bearing, got ${bearing}`);

  const pts = interpolatePolylineWaypoints(waypoints, 25);
  assert.equal(pts.length, 25);
  assert.equal(pts[0].distanceMeters, 0);
  assert.ok(pts[pts.length - 1].distanceMeters > 12_000 && pts[pts.length - 1].distanceMeters < 15_000);

  const fakePsgc = {
    psgc: "test",
    regions: [],
    provdists: [{ code: "0500500000", regCode: "05", name: "Albay", level: "Prov", bbox: [123.3, 12.9, 124.0, 13.5] as [number, number, number, number] }],
    municities: [
      { code: "0500506000", provCode: "0500500000", regCode: "05", name: "Legazpi City", level: "City", bbox: [123.67, 13.12, 123.8, 13.27] as [number, number, number, number] },
      { code: "0500516000", provCode: "0500500000", regCode: "05", name: "Santo Domingo", level: "Mun", bbox: [123.73, 13.22, 123.82, 13.3] as [number, number, number, number] },
    ],
  };

  const rawSamples = pts.map((p, i) => ({
    ...p,
    elevationMeters: Math.max(0, 2400 - i * 100),
  }));

  const profile = buildProfileFromSamples({
    kind: "ridge-to-reef",
    title: "Mayon Volcano",
    rawSamples,
    psgcIndex: fakePsgc,
  });

  assert.equal(profile.maxElevationMeters, 2400);
  assert.equal(profile.minElevationMeters, 0);
  assert.equal(profile.elevationGainMeters, 0);
  assert.equal(profile.elevationLossMeters, 2400);
  assert.ok(profile.avgSlopePercent > 14 && profile.avgSlopePercent < 25, `got ${profile.avgSlopePercent}%`);
  assert.ok(profile.crossedMunicipalities.some((m) => m.name === "Legazpi City"));

  const overlay = buildTransectGeoJson(profile, 5);
  assert.equal(overlay.features.length, 4); // line + start + end + active cursor
  assert.equal(chooseProfileDemZoom(5_000), 12);
  assert.equal(chooseProfileDemZoom(25_000), 11);
  assert.equal(chooseProfileDemZoom(80_000), 10);
  assert.equal(chooseProfileDemZoom(200_000), 9);
});

test("grade uses measured distance even with sub-meter sample intervals", () => {
  const profile = buildProfileFromSamples({
    title: "Short path",
    kind: "custom-path",
    rawSamples: Array.from({length: 96}, (_, i) => ({
      lng: 121, lat: 14, distanceMeters: 20 * i / 95, elevationMeters: 5 * i / 95,
    })),
  });
  assert.ok(Math.abs(profile.avgSlopePercent - 25) < 0.001);
});

test("curated Explore collections and Guided Tours are complete and within Philippine bounds", () => {
  const seenIds = new Set<string>();
  const [[minLng, minLat], [maxLng, maxLat]] = PH_MAX_BOUNDS;
  const validCollections = new Set(EXPLORE_COLLECTIONS.map((c) => c.id));

  assert.ok(CURATED_DESTINATIONS.length >= 16);
  for (const dest of CURATED_DESTINATIONS) {
    assert.ok(!seenIds.has(dest.id), `duplicate destination id ${dest.id}`);
    seenIds.add(dest.id);
    assert.ok(validCollections.has(dest.collection), `invalid collection ${dest.collection}`);
    assert.ok(dest.center[0] >= minLng && dest.center[0] <= maxLng, `${dest.id} lng out of bounds`);
    assert.ok(dest.center[1] >= minLat && dest.center[1] <= maxLat, `${dest.id} lat out of bounds`);
    assert.ok(dest.exaggeration >= 1.0 && dest.exaggeration <= 3.0);
    assert.ok(dest.geographicNote.length > 20);
  }

  assert.ok(GUIDED_TOURS.length >= 3);
  for (const tour of GUIDED_TOURS) {
    assert.ok(tour.stops.length >= 3);
    for (const stop of tour.stops) {
      assert.ok(getDestinationById(stop.destinationId), `missing tour destination ${stop.destinationId}`);
      assert.ok(stop.narrationEn.length > 10);
      assert.ok(stop.narrationFil.length > 10);
    }
  }
});

test("i18n EN/FIL dictionary, methodology metadata, and export slugifier are consistent", () => {
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const filKeys = Object.keys(TRANSLATIONS.fil).sort();
  assert.deepEqual(enKeys, filKeys);
  assert.equal(t("en", "ridgeToReef"), "Ridge to Reef");
  assert.equal(t("fil", "ridgeToReef"), "Bundok sa Dagat");

  assert.ok(ATLAS_METHODOLOGIES.length >= 4);
  for (const m of ATLAS_METHODOLOGIES) {
    assert.ok(m.source.length > 5);
    assert.ok(m.limitationEn.length > 10);
    assert.ok(m.limitationFil.length > 10);
  }

  assert.equal(slugifyFilename("Osmeña Peak & Cebu Highlands"), "osmena-peak-cebu-highlands");
  assert.equal(slugifyFilename("   "), "philippines");
});

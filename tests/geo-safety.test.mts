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

const { PH_MAX_BOUNDS, PH_MIN_ZOOM } = await import("../src/lib/ph-presets.ts");
const { PH_PROVINCE_LABELS_GEOJSON } = await import("../src/lib/ph-provinces.ts");
const { isGeographicZoneResult } = await import("../src/lib/geocoder.ts");
const { parseUrlLocationState, sanitizeUrlText } = await import("../src/lib/url-state.ts");
const {
  buildCoastSpatialIndex,
  formatCoastDistance,
  queryNearestCoastDistance,
} = await import("../src/lib/coast-distance.ts");
const {
  buildDistrictBarangaysOverlay,
  buildOfficialCityLabelsFromIndex,
  compareSubdivisionNames,
  computePolygonLabelPoint,
  findMunisIntersectingBounds,
  formatOfficialCityLabel,
  isPointInGeometry,
  loadBarangaysForDistrict,
  loadOfficialBarangaysInBounds,
  loadSubdivisionMapOverlay,
  loadSubdivisionsForBoundary,
  normalizePsgcName,
  resolveHiresGeojsonSpec,
  resolvePsgcBoundary,
  setDistrictsIndexForTesting,
  setPsgcIndexForTesting,
} = await import("../src/lib/psgc-boundaries.ts");
const {
  formatPopulation,
  setPopulationSummaryForTesting,
  setRegionBarangayPopulationsForTesting,
} = await import("../src/lib/ph-population.ts");
const {
  assignNonAdjacentColors,
  buildSubdivisionOverlay,
  formatSubdivisionMapLabel,
  SUBDIVISION_NEUTRAL_AREA_COLOR,
} = await import("../src/lib/subdivision-map.ts");
const {
  buildPhilippinesMapStyle,
  CLICKABLE_PLACE_LAYER_IDS,
  getPlaceLayerVisibility,
  getPlaceTierColor,
  LAYER_IDS,
  MAP_PLACE_LABEL_COLORS,
  SUBDIVISION_OVERLAY_LAYER_IDS,
} = await import("../src/lib/map-style.ts");
const {
  buildAccuracyCircleGeoJSON,
  filterAndSmoothLocationFix,
  formatAccuracy,
  formatGeolocationError,
  getLocationQuality,
  getZoomForLocationAccuracy,
  isWithinPhilippinesBounds,
} = await import("../src/lib/location-tracker.ts");
const {
  distancePointToBboxKm,
  haversineDistanceKm,
  isCandidateWithinProximity,
  scoreBoundaryCandidate,
} = await import("../src/lib/place-boundaries.ts");

const SAMPLE_SQUARE = {
  type: "Polygon",
  coordinates: [
    [
      [120.0, 14.0],
      [120.1, 14.0],
      [120.1, 14.1],
      [120.0, 14.1],
      [120.0, 14.0],
    ],
  ],
};

test("haversineDistanceKm and distancePointToBboxKm compute accurate distances", () => {
  const manilaToCebu = haversineDistanceKm(120.9842, 14.5995, 123.8854, 10.3157);
  assert.ok(manilaToCebu > 550 && manilaToCebu < 590, `got ${manilaToCebu}`);

  // Inside bbox -> 0 km
  assert.equal(distancePointToBboxKm(121.2, 14.2, [14.0, 14.5, 121.0, 121.5]), 0);

  // Outside bbox -> positive km
  const outside = distancePointToBboxKm(123.88, 10.31, [14.0, 14.5, 121.0, 121.5]);
  assert.ok(outside > 450, `expected > 450km, got ${outside}`);
});

test("homonym proximity gate rejects far-away same-name cities even with polygons", () => {
  const clickedSanFernandoCebu = {
    name: "San Fernando",
    tier: "municipality" as const,
    osmClass: "town",
    lng: 123.705,
    lat: 10.163,
  };

  const sanFernandoPampanga = {
    place_id: 1,
    osm_type: "relation" as const,
    osm_id: 1001,
    name: "San Fernando",
    display_name: "San Fernando, Pampanga, Central Luzon, Philippines",
    category: "boundary",
    type: "administrative",
    addresstype: "city",
    lat: "15.0286",
    lon: "120.6898",
    boundingbox: ["14.98", "15.10", "120.63", "120.75"] as [string, string, string, string],
    geojson: SAMPLE_SQUARE,
  };

  const sanFernandoCebuLocal = {
    place_id: 2,
    osm_type: "relation" as const,
    osm_id: 1002,
    name: "San Fernando",
    display_name: "San Fernando, Cebu, Central Visayas, Philippines",
    category: "boundary",
    type: "administrative",
    addresstype: "municipality",
    lat: "10.163",
    lon: "123.705",
    boundingbox: ["10.12", "10.22", "123.64", "123.74"] as [string, string, string, string],
    geojson: SAMPLE_SQUARE,
  };

  assert.equal(isCandidateWithinProximity(sanFernandoPampanga, clickedSanFernandoCebu), false);
  assert.equal(scoreBoundaryCandidate(sanFernandoPampanga, clickedSanFernandoCebu), -Infinity);

  assert.equal(isCandidateWithinProximity(sanFernandoCebuLocal, clickedSanFernandoCebu), true);
  assert.ok(scoreBoundaryCandidate(sanFernandoCebuLocal, clickedSanFernandoCebu) > 200);
});

test("barangay proximity gate rejects far-away Poblacion and rejects province-sized spans", () => {
  const clickedPoblacionDavao = {
    name: "Poblacion",
    tier: "barangay" as const,
    osmClass: "suburb",
    lng: 125.612,
    lat: 7.065,
  };

  const poblacionMakati = {
    place_id: 10,
    osm_type: "relation" as const,
    osm_id: 2001,
    name: "Poblacion",
    display_name: "Poblacion, Makati, Metro Manila, Philippines",
    category: "boundary",
    type: "administrative",
    addresstype: "suburb",
    lat: "14.565",
    lon: "121.031",
    boundingbox: ["14.558", "14.571", "121.024", "121.038"] as [string, string, string, string],
    geojson: SAMPLE_SQUARE,
  };

  const provinceSizedSpan = {
    place_id: 11,
    osm_type: "relation" as const,
    osm_id: 2002,
    name: "Davao del Sur",
    display_name: "Davao del Sur, Davao Region, Philippines",
    category: "boundary",
    type: "administrative",
    addresstype: "state",
    lat: "6.80",
    lon: "125.40",
    boundingbox: ["6.20", "7.30", "125.00", "125.80"] as [string, string, string, string],
    geojson: SAMPLE_SQUARE,
  };

  assert.equal(isCandidateWithinProximity(poblacionMakati, clickedPoblacionDavao), false);
  assert.equal(isCandidateWithinProximity(provinceSizedSpan, clickedPoblacionDavao), false);
});

test("elongated province (Palawan) passes proximity gate when clicked inside its bounds", () => {
  const clickedPalawan = {
    name: "Palawan",
    tier: "province" as const,
    osmClass: "province",
    lng: 118.72,
    lat: 9.78,
  };

  const palawanCandidate = {
    place_id: 20,
    osm_type: "relation" as const,
    osm_id: 1506939,
    name: "Palawan",
    display_name: "Palawan, MIMAROPA, Philippines",
    category: "boundary",
    type: "administrative",
    addresstype: "state",
    lat: "10.20",
    lon: "119.10",
    boundingbox: ["7.80", "12.40", "116.90", "121.30"] as [string, string, string, string],
    geojson: SAMPLE_SQUARE,
  };

  assert.equal(isCandidateWithinProximity(palawanCandidate, clickedPalawan), true);
  assert.ok(scoreBoundaryCandidate(palawanCandidate, clickedPalawan) > 200);
});

test("URL state parser validates PH bounds and sanitizes untrusted text", () => {
  const coord = parseUrlLocationState("?lat=14.58860&lng=120.98460&z=13.3&p=45&b=-28");
  assert.deepEqual(coord, {
    kind: "coordinate",
    lat: 14.5886,
    lng: 120.9846,
    zoom: 13.3,
    pitch: 45,
    bearing: -28,
    label: undefined,
  });

  // Out of PH bounds -> rejected
  assert.equal(parseUrlLocationState("?lat=40.7128&lng=-74.0060&z=12"), null);

  // Place with exact OSM reference
  const place = parseUrlLocationState(
    "?place=Laguna&tier=province&lat=14.23&lng=121.35&osm=relation:1503483"
  );
  assert.equal(place?.kind, "place");
  if (place?.kind === "place") {
    assert.equal(place.name, "Laguna");
    assert.equal(place.tier, "province");
    assert.equal(place.osmType, "relation");
    assert.equal(place.osmId, 1503483);
  }

  // Control chars, bidi overrides, and oversized strings are sanitized
  const dirty = "\u202EBarangay\u0000\n\t   Lahug  " + "x".repeat(200);
  const cleaned = sanitizeUrlText(dirty);
  assert.ok(cleaned && cleaned.length === 100);
  assert.ok(!cleaned.includes("\u202E"));
  assert.ok(!cleaned.includes("\u0000"));
  assert.ok(cleaned.startsWith("Barangay Lahug"));

  // Invalid preset slug rejected
  assert.equal(parseUrlLocationState("?preset=../../etc/passwd"), null);
});

test("isGeographicZoneResult distinguishes regions/zones from non-region landmarks", () => {
  const laguna = {
    placeId: 1,
    displayName: "Laguna, CALABARZON, Philippines",
    primaryName: "Laguna",
    secondaryName: "CALABARZON",
    lat: 14.23,
    lon: 121.35,
    category: "boundary",
    type: "administrative",
    addressType: "state",
  };
  const mountApo = {
    placeId: 2,
    displayName: "Mount Apo, Davao del Sur, Philippines",
    primaryName: "Mount Apo",
    secondaryName: "Davao del Sur",
    lat: 6.9875,
    lon: 125.2708,
    category: "natural",
    type: "volcano",
    addressType: "volcano",
  };
  const mallOfAsia = {
    placeId: 3,
    displayName: "SM Mall of Asia, Pasay, Metro Manila, Philippines",
    primaryName: "SM Mall of Asia",
    secondaryName: "Pasay, Metro Manila",
    lat: 14.535,
    lon: 120.982,
    category: "shop",
    type: "mall",
    addressType: "shop",
  };

  assert.equal(isGeographicZoneResult(laguna), true);
  assert.equal(isGeographicZoneResult(mountApo), false);
  assert.equal(isGeographicZoneResult(mallOfAsia), false);
});

test("all 83 curated Philippine province anchors are unique and within PH_MAX_BOUNDS", () => {
  const features = PH_PROVINCE_LABELS_GEOJSON.features;
  assert.equal(features.length, 83);
  const seen = new Set<string>();
  for (const f of features) {
    const [lng, lat] = f.geometry.coordinates;
    assert.ok(!seen.has(f.properties.name), `duplicate province: ${f.properties.name}`);
    seen.add(f.properties.name);
    assert.ok(
      lng >= PH_MAX_BOUNDS[0][0] &&
        lng <= PH_MAX_BOUNDS[1][0] &&
        lat >= PH_MAX_BOUNDS[0][1] &&
        lat <= PH_MAX_BOUNDS[1][1],
      `${f.properties.name} out of PH bounds: [${lng}, ${lat}]`
    );
  }
});

test("Philippine coastline index computes accurate nearest sea distance and land/sea state", () => {
  const raw = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/data/ph-coastline.json"),
    "utf8"
  );
  const index = buildCoastSpatialIndex(JSON.parse(raw));

  // Baguio City (~25-30 km from Lingayen Gulf / La Union coast, on land)
  const baguio = queryNearestCoastDistance(index, 120.596, 16.4023);
  assert.ok(baguio && baguio.onLand);
  assert.ok(baguio.distanceMeters > 20_000 && baguio.distanceMeters < 35_000);

  // Manila Bay open water (over sea, ~10-15 km offshore)
  const manilaBay = queryNearestCoastDistance(index, 120.8, 14.55);
  assert.ok(manilaBay && !manilaBay.onLand);
  assert.ok(manilaBay.distanceMeters > 8_000 && manilaBay.distanceMeters < 18_000);

  // Laguna de Bay (inland freshwater lake -> should still measure to ocean coast, not 0m!)
  const lagunaLake = queryNearestCoastDistance(index, 121.25, 14.38);
  assert.ok(lagunaLake && lagunaLake.onLand);
  assert.ok(lagunaLake.distanceMeters > 20_000);

  // Unit formatting
  assert.equal(formatCoastDistance(420, "m"), "420m");
  assert.equal(formatCoastDistance(4250, "m"), "4.3km");
  assert.equal(formatCoastDistance(300, "ft"), "984ft");
  assert.equal(formatCoastDistance(4828, "ft"), "3.0mi");
});

test("PSGC spatial index covers all 18 regions, 88 provdists, and 1,600+ municities", () => {
  const raw = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/data/ph-psgc-index.json"),
    "utf8"
  );
  const idx = JSON.parse(raw);
  assert.equal(idx.regions.length, 18);
  assert.ok(idx.provdists.length >= 85);
  assert.ok(idx.municities.length >= 1600);

  // Normalization aligns OSM names with official PSGC names
  assert.equal(normalizePsgcName("City of Cebu"), normalizePsgcName("Cebu City"));
  assert.equal(normalizePsgcName("Sto. Domingo"), normalizePsgcName("Santo Domingo"));
  assert.equal(normalizePsgcName("Brgy. 649"), normalizePsgcName("Barangay 649"));
  assert.equal(normalizePsgcName("Sta. Cruz (Pob.)"), normalizePsgcName("Santa Cruz"));

  // Point-in-polygon check
  assert.equal(isPointInGeometry(120.05, 14.05, SAMPLE_SQUARE), true);
  assert.equal(isPointInGeometry(121.05, 14.05, SAMPLE_SQUARE), false);
});

test("PSGC subdivision listing returns sorted cities/municipalities for provinces and NCR", async () => {
  const raw = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/data/ph-psgc-index.json"),
    "utf8"
  );
  setPsgcIndexForTesting(JSON.parse(raw));

  // Natural sort keeps Barangay 2 before Barangay 10
  const names = ["Barangay 10", "Barangay 2", "Barangay 1", "Barangay 100"];
  names.sort(compareSubdivisionNames);
  assert.deepEqual(names, ["Barangay 1", "Barangay 2", "Barangay 10", "Barangay 100"]);

  // Laguna province -> 30 cities & municipalities (even when matched from OSM search without psgcCode)
  const lagunaList = await loadSubdivisionsForBoundary({
    id: "relation-1503483",
    name: "Laguna",
    displayName: "Laguna, CALABARZON, Philippines",
    subtitle: "CALABARZON",
    tier: "province",
    center: [121.35, 14.23],
    bounds: [
      [121.0, 13.96],
      [121.62, 14.58],
    ],
    geometry: SAMPLE_SQUARE,
    isApproximate: false,
    parents: [],
  });
  assert.ok(lagunaList);
  assert.equal(lagunaList.childLabel, "Cities & Municipalities");
  assert.equal(lagunaList.items.length, 30);
  assert.ok(lagunaList.items.some((i) => i.name.includes("Calamba")));
  assert.ok(lagunaList.items.some((i) => i.name.includes("Santa Rosa")));

  // Metro Manila / NCR -> 17 cities & municipalities directly (skipping NCR districts)
  const ncrList = await loadSubdivisionsForBoundary({
    id: "psgc-reg-1300000000",
    psgcCode: "1300000000",
    name: "Metro Manila",
    displayName: "Metro Manila, Philippines",
    subtitle: "Philippines",
    tier: "region",
    center: [121.02, 14.6],
    bounds: [
      [120.9, 14.35],
      [121.13, 14.78],
    ],
    geometry: SAMPLE_SQUARE,
    isApproximate: false,
    parents: [],
  });
  assert.ok(ncrList);
  assert.equal(ncrList.childLabel, "Cities & Municipalities");
  assert.equal(ncrList.items.length, 17);
  assert.ok(ncrList.items.some((i) => i.name === "Manila"));
  assert.ok(ncrList.items.some((i) => i.name === "Quezon City"));
});

test("non-barangay place inside a barangay does not hijack to the enclosing barangay", async () => {
  const raw = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/data/ph-psgc-index.json"),
    "utf8"
  );
  setPsgcIndexForTesting(JSON.parse(raw));

  const originalFetch = globalThis.fetch;
  const mockBgyCollection = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {
          adm4_psgc: 1380301001,
          adm4_en: "Bel-Air",
          geo_level: "Bgy",
        },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [121.02, 14.55],
              [121.04, 14.55],
              [121.04, 14.57],
              [121.02, 14.57],
              [121.02, 14.55],
            ],
          ],
        },
      },
    ],
  };

  globalThis.fetch = (async () =>
    new Response(JSON.stringify(mockBgyCollection), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;

  try {
    // Clicking a place covered by Bel-Air (Salcedo Village) must NOT return Bel-Air
    const nonBarangay = await resolvePsgcBoundary({
      name: "Salcedo Village",
      tier: "barangay",
      osmClass: "neighbourhood",
      lng: 121.026,
      lat: 14.56,
    });
    assert.equal(nonBarangay, null);

    // Clicking the actual barangay Bel-Air returns Bel-Air cleanly
    const actualBarangay = await resolvePsgcBoundary({
      name: "Bel-Air",
      tier: "barangay",
      osmClass: "suburb",
      lng: 121.028,
      lat: 14.563,
    });
    assert.ok(actualBarangay);
    assert.equal(actualBarangay.name, "Bel-Air");
    assert.equal(actualBarangay.tier, "barangay");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Barangays Only hides OSM neighbourhood/subdivision layer and loads only official PSGC Bgy entries", async () => {
  // 1. Style verification: OSM placeLabelsBarangay (which includes subdivisions/puroks/sitios)
  //    MUST be hidden when barangaysOnly is enabled, while official PSGC layers are visible.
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
    barangaysOnly: true,
  });

  const layerById = new Map(style.layers.map((l) => [l.id, l]));
  assert.equal(layerById.get(LAYER_IDS.placeLabelsBarangay)?.layout?.visibility, "none");
  assert.equal(layerById.get(LAYER_IDS.roadLabels)?.layout?.visibility, "none");
  assert.equal(layerById.get(LAYER_IDS.placeLabelsCity)?.layout?.visibility, "none");
  assert.equal(layerById.get(LAYER_IDS.officialBarangayLabels)?.layout?.visibility, "visible");
  assert.equal(layerById.get(LAYER_IDS.officialBarangayBorders)?.layout?.visibility, "visible");

  // 2. Concave C-shaped polygon label point must fall inside the polygon
  const cShape = {
    type: "Polygon" as const,
    coordinates: [
      [
        [125.67, 7.3],
        [125.7, 7.3],
        [125.7, 7.31],
        [125.68, 7.31],
        [125.68, 7.32],
        [125.7, 7.32],
        [125.7, 7.33],
        [125.67, 7.33],
        [125.67, 7.3],
      ],
    ],
  };
  const anchor = computePolygonLabelPoint(cShape);
  assert.equal(isPointInGeometry(anchor[0], anchor[1], cShape), true);

  // 3. Official PSGC viewport loader keeps ONLY geo_level === "Bgy" (e.g., Gredu, Santo Niño, New Pandan)
  const raw = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/data/ph-psgc-index.json"),
    "utf8"
  );
  const index = JSON.parse(raw);
  setPsgcIndexForTesting(index);

  const panaboBounds = { west: 125.66, south: 7.29, east: 125.71, north: 7.33 };
  const intersecting = findMunisIntersectingBounds(index, panaboBounds, 4);
  assert.ok(
    intersecting.some((m) => /panabo/i.test(m.name)),
    "expected Panabo City in intersecting municipalities"
  );

  const originalFetch = globalThis.fetch;
  const mockPanaboFc = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { adm4_psgc: 1102315010, adm4_en: "Gredu (Pob.)", geo_level: "Bgy" },
        geometry: {
          type: "Polygon",
          coordinates: [[[125.675, 7.302], [125.685, 7.302], [125.685, 7.312], [125.675, 7.312], [125.675, 7.302]]],
        },
      },
      {
        type: "Feature",
        properties: { adm4_psgc: 1102315022, adm4_en: "New Pandan (Pob.)", geo_level: "Bgy" },
        geometry: {
          type: "Polygon",
          coordinates: [[[125.686, 7.305], [125.696, 7.305], [125.696, 7.315], [125.686, 7.315], [125.686, 7.305]]],
        },
      },
      {
        type: "Feature",
        properties: { adm4_psgc: 1102315035, adm4_en: "Santo Niño", geo_level: "Bgy" },
        geometry: {
          type: "Polygon",
          coordinates: [[[125.67, 7.314], [125.68, 7.314], [125.68, 7.324], [125.67, 7.324], [125.67, 7.314]]],
        },
      },
      {
        type: "Feature",
        properties: { adm4_psgc: 1102315999, adm4_en: "JC Homes", geo_level: "SubMun" },
        geometry: {
          type: "Polygon",
          coordinates: [[[125.672, 7.308], [125.676, 7.308], [125.676, 7.311], [125.672, 7.311], [125.672, 7.308]]],
        },
      },
    ],
  };

  globalThis.fetch = (async () =>
    new Response(JSON.stringify(mockPanaboFc), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;

  try {
    const result = await loadOfficialBarangaysInBounds(panaboBounds);
    const names = result.labels.features.map((f) => f.properties.name);
    assert.deepEqual(names.sort(), ["Gredu (Pob.)", "New Pandan (Pob.)", "Santo Niño"]);
    assert.equal(names.includes("JC Homes"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("location tracker validates Philippine bounds, formats accuracy/errors, and builds geodesic accuracy ring", () => {
  // Inside Philippines (Panabo City & Manila)
  assert.equal(isWithinPhilippinesBounds(125.684, 7.308), true);
  assert.equal(isWithinPhilippinesBounds(120.984, 14.599), true);
  // Outside Philippines (Tokyo & San Francisco)
  assert.equal(isWithinPhilippinesBounds(139.69, 35.69), false);
  assert.equal(isWithinPhilippinesBounds(-122.41, 37.77), false);

  assert.equal(formatAccuracy(18.4, "m"), "±18 m");
  assert.equal(formatAccuracy(1500, "m"), "±1.5 km");
  assert.equal(formatAccuracy(10, "ft"), "±33 ft");
  assert.ok(/denied/i.test(formatGeolocationError(1)));
  assert.ok(/timed out/i.test(formatGeolocationError(3)));

  // Quality tiers and accuracy-proportional zoom prevent zooming to wrong street on coarse PC IP fixes
  assert.equal(getLocationQuality(12, "gps").tier, "precise");
  assert.equal(getLocationQuality(120, "gps").tier, "moderate");
  assert.equal(getLocationQuality(5000, "gps").isCoarse, true);
  assert.equal(getLocationQuality(8, "manual").tier, "manual");
  assert.ok(getZoomForLocationAccuracy(12) > getZoomForLocationAccuracy(5000));

  // Best-fix filtering rejects degraded coarse spikes and never overwrites a manual PC calibration pin
  const preciseFix = {
    lng: 125.684,
    lat: 7.308,
    accuracyMeters: 15,
    heading: null,
    speedMps: 0,
    timestamp: 1_000_000,
    source: "gps" as const,
  };
  const coarseSpike = {
    lng: 125.72,
    lat: 7.35,
    accuracyMeters: 4500,
    heading: null,
    speedMps: null,
    timestamp: 1_005_000,
    source: "gps" as const,
  };
  assert.deepEqual(filterAndSmoothLocationFix(preciseFix, coarseSpike), preciseFix);

  const manualPin = { ...preciseFix, source: "manual" as const, accuracyMeters: 8 };
  assert.deepEqual(filterAndSmoothLocationFix(manualPin, coarseSpike), manualPin);

  const ring = buildAccuracyCircleGeoJSON(125.684, 7.308, 120, 32);
  assert.equal(ring.features.length, 1);
  const coords = ring.features[0].geometry.coordinates[0];
  assert.equal(coords.length, 33);
  // Closed ring
  assert.deepEqual(coords[0], coords[coords.length - 1]);
  // Radius roughly 120m from center
  const sampleDistKm = haversineDistanceKm(125.684, 7.308, coords[0][0], coords[0][1]);
  assert.ok(sampleDistKm > 0.1 && sampleDistKm < 0.14, `got ${sampleDistKm}km`);
});

test("Provinces Only and Cities Only modes isolate layers and render all provinces at max zoom out", () => {
  // Visibility matrix across all 5 place label modes
  assert.equal(getPlaceLayerVisibility("provinces").provincesOnly, "visible");
  assert.equal(getPlaceLayerVisibility("provinces").citiesOnly, "none");
  assert.equal(getPlaceLayerVisibility("provinces").allModeLayers, "none");
  assert.equal(getPlaceLayerVisibility("provinces").barangaysOnly, "none");

  assert.equal(getPlaceLayerVisibility("cities").citiesOnly, "visible");
  assert.equal(getPlaceLayerVisibility("cities").provincesOnly, "none");
  assert.equal(getPlaceLayerVisibility("cities").allModeLayers, "none");
  assert.equal(getPlaceLayerVisibility("cities").barangaysOnly, "none");

  // Provinces Only layer allows full overlap & ignores placement so all 83 provinces appear at max zoom out
  const provStyle = buildPhilippinesMapStyle({
    contourTileUrl: "https://example.com/{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    clickablePlaces: true,
    placeLabelsMode: "provinces",
  });
  const provOnlyLayer = provStyle.layers.find((l) => l.id === LAYER_IDS.provincesOnlyLabels) as
    | { layout?: Record<string, unknown>; minzoom?: number }
    | undefined;
  assert.ok(provOnlyLayer);
  assert.equal(provOnlyLayer.layout?.visibility, "visible");
  assert.equal(provOnlyLayer.layout?.["text-allow-overlap"], true);
  assert.equal(provOnlyLayer.layout?.["text-ignore-placement"], true);
  assert.ok((provOnlyLayer.minzoom ?? 0) <= 4.5);

  // Official PSGC cities dataset contains all 149 Philippine cities with crisp formatted names
  const raw = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/data/ph-psgc-index.json"),
    "utf8"
  );
  const cityCollection = buildOfficialCityLabelsFromIndex(JSON.parse(raw));
  assert.equal(cityCollection.features.length, 149);
  assert.equal(formatOfficialCityLabel("City of Panabo"), "Panabo City");
  assert.equal(formatOfficialCityLabel("City of Manila"), "Manila");
  assert.equal(formatOfficialCityLabel("Quezon City"), "Quezon City");
  assert.ok(cityCollection.features.some((f) => f.properties.name === "Panabo City"));
  assert.ok(cityCollection.features.some((f) => f.properties.name === "Manila"));
  assert.ok(cityCollection.features.some((f) => f.properties.name === "Davao City"));
});

test("green parent-context boundary layers sit directly beneath selected place layers", () => {
  const style = buildPhilippinesMapStyle({
    contourTileUrl: "https://example.com/{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    clickablePlaces: true,
    placeLabelsMode: "all",
  });

  const parentOutlineIdx = style.layers.findIndex((l) => l.id === LAYER_IDS.selectedParentOutline);
  const placeFillIdx = style.layers.findIndex((l) => l.id === LAYER_IDS.selectedPlaceFill);
  const parentOutline = style.layers[parentOutlineIdx] as
    | { paint?: Record<string, unknown> }
    | undefined;

  assert.ok(parentOutlineIdx >= 0, "selectedParentOutline layer must exist");
  assert.ok(placeFillIdx > parentOutlineIdx, "parent context outline must render beneath selected place");
  assert.equal(parentOutline?.paint?.["line-color"], "#42c987");
});

test("ph-districts.json covers 100% of all 82 Philippine provinces and all 1,616 provincial LGUs with zero duplicates", () => {
  const baseDir = path.dirname(fileURLToPath(import.meta.url));
  const psgcIndex = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-psgc-index.json"), "utf8")
  );
  const districtsIndex = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-districts.json"), "utf8")
  );

  const regularProvs = psgcIndex.provdists.filter(
    (p: { level: string; name: string }) =>
      p.level === "Prov" && !/Not a Province|Special Geographic/i.test(p.name)
  );
  assert.equal(regularProvs.length, 82);

  let totalVerifiedLgus = 0;
  for (const prov of regularProvs) {
    const rec = districtsIndex.provinces[prov.code];
    assert.ok(rec, `Missing province in ph-districts.json: ${prov.name} (${prov.code})`);
    assert.ok(
      rec.districts.length >= 2,
      `Expected at least 2 districts for ${prov.name}, got ${rec.districts.length}`
    );

    const expectedCodes = new Set(
      psgcIndex.municities
        .filter((m: { provCode: string }) => m.provCode === prov.code)
        .map((m: { code: string }) => m.code)
    );
    const seen = new Set<string>();
    for (const dist of rec.districts) {
      assert.ok(dist.muniCodes.length >= 1, `Empty district ${dist.name} in ${prov.name}`);
      for (const c of dist.muniCodes) {
        assert.equal(seen.has(c), false, `Duplicate LGU ${c} in ${prov.name}`);
        assert.equal(expectedCodes.has(c), true, `Unknown LGU ${c} in ${prov.name}`);
        seen.add(c);
      }
    }
    assert.equal(
      seen.size,
      expectedCodes.size,
      `Missing LGUs in ${prov.name}: mapped ${seen.size} vs expected ${expectedCodes.size}`
    );
    totalVerifiedLgus += seen.size;
  }

  assert.equal(totalVerifiedLgus, 1616);

  // Spot check key provinces
  assert.equal(districtsIndex.provinces["702200000"].districts.length, 10); // Cebu: 7 Leg. + Cebu/Lapu-Lapu/Mandaue
  assert.equal(districtsIndex.provinces["402100000"].districts.length, 8); // Cavite: 8 Leg.
  assert.equal(districtsIndex.provinces["401000000"].districts.length, 6); // Batangas: 6 Leg.
  assert.equal(districtsIndex.provinces["1401100000"].kind, "provincial-board"); // Benguet: 2 Board + Baguio City
  assert.equal(districtsIndex.provinces["1401100000"].districts.length, 3);
});

test("subdivision map graph coloring assigns non-adjacent pastel colors and separates district outer/internal borders", () => {
  const makeSquare = (x0: number, y0: number, x1: number, y1: number) => ({
    type: "Polygon" as const,
    coordinates: [
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ],
    ],
  });

  // 2x2 grid of touching polygons: A (NW), B (NE), C (SW), D (SE)
  const units = [
    {
      code: "A",
      groupCode: "A",
      name: "Alpha (Pob.)",
      groupName: "Alpha (Pob.)",
      mapLabel: formatSubdivisionMapLabel("Alpha (Pob.)"),
      tier: "municipality" as const,
      geometry: makeSquare(123.0, 10.1, 123.1, 10.2),
    },
    {
      code: "B",
      groupCode: "B",
      name: "Beta",
      groupName: "Beta",
      mapLabel: formatSubdivisionMapLabel("Beta"),
      tier: "municipality" as const,
      geometry: makeSquare(123.1, 10.1, 123.2, 10.2),
    },
    {
      code: "C",
      groupCode: "C",
      name: "Gamma",
      groupName: "Gamma",
      mapLabel: formatSubdivisionMapLabel("Gamma"),
      tier: "municipality" as const,
      geometry: makeSquare(123.0, 10.0, 123.1, 10.1),
    },
    {
      code: "D",
      groupCode: "D",
      name: "Delta",
      groupName: "Delta",
      mapLabel: formatSubdivisionMapLabel("Delta"),
      tier: "municipality" as const,
      geometry: makeSquare(123.1, 10.0, 123.2, 10.1),
    },
  ];

  assert.equal(formatSubdivisionMapLabel("Alpha (Pob.)"), "Alpha");
  assert.equal(formatSubdivisionMapLabel("Poblacion"), "Poblacion");

  const colors = assignNonAdjacentColors(units);
  // All 4 share the center vertex (123.1, 10.1), so every pair must get a distinct pastel color
  assert.equal(new Set(Object.values(colors)).size, 4);

  // District mode: group A+B into 1st District, C+D into 2nd District
  const districtUnits = units.map((u) => {
    const isFirst = u.code === "A" || u.code === "B";
    return {
      ...u,
      groupCode: isFirst ? "d1" : "d2",
      groupName: isFirst ? "1st District" : "2nd District",
      mapLabel: isFirst ? "1st District" : "2nd District",
    };
  });

  const distOverlay = buildSubdivisionOverlay(districtUnits, { isDistrictMode: true });
  assert.equal(distOverlay.fills.features.length, 4);
  assert.equal(distOverlay.labels.features.length, 2);
  assert.notEqual(distOverlay.colorByGroupCode["d1"], distOverlay.colorByGroupCode["d2"]);
  // Shared edges A|B and C|D must go into internalBorders, while outer perimeter + inter-district boundary go into outerBorders
  assert.ok(distOverlay.internalBorders.features.length >= 2);
  assert.ok(distOverlay.outerBorders.features.length >= 2);
});

test("subdivision map toggle controls layer visibility in style and loads provincial + NCR districts", async () => {
  const baseDir = path.dirname(fileURLToPath(import.meta.url));
  setPsgcIndexForTesting(
    JSON.parse(readFileSync(path.resolve(baseDir, "../public/data/ph-psgc-index.json"), "utf8"))
  );
  setDistrictsIndexForTesting(
    JSON.parse(readFileSync(path.resolve(baseDir, "../public/data/ph-districts.json"), "utf8"))
  );

  const styleOn = buildPhilippinesMapStyle({
    contourTileUrl: "https://example.com/{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    showSubdivisionMap: true,
    clickablePlaces: true,
  });
  const styleOff = buildPhilippinesMapStyle({
    contourTileUrl: "https://example.com/{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    showSubdivisionMap: false,
    clickablePlaces: true,
  });

  for (const layerId of SUBDIVISION_OVERLAY_LAYER_IDS) {
    const onLayer = styleOn.layers.find((l) => l.id === layerId);
    const offLayer = styleOff.layers.find((l) => l.id === layerId);
    assert.equal(onLayer?.layout?.visibility, "visible", `${layerId} should be visible when ON`);
    assert.equal(offLayer?.layout?.visibility, "none", `${layerId} should be hidden when OFF`);
  }

  // Ensure subdivisionOverlayLabels text-size uses a single top-level zoom interpolate (MapLibre spec requirement)
  const subLabelLayer = styleOn.layers.find((l) => l.id === LAYER_IDS.subdivisionOverlayLabels) as
    | { layout?: Record<string, unknown> }
    | undefined;
  const textSizeExpr = subLabelLayer?.layout?.["text-size"];
  assert.ok(Array.isArray(textSizeExpr) && textSizeExpr[0] === "interpolate");
  const serializedExpr = JSON.stringify(textSizeExpr);
  assert.equal((serializedExpr.match(/"zoom"/g) ?? []).length, 1);

  // Province (Cebu) exposes Districts toggle with 10 districts
  const cebuList = await loadSubdivisionsForBoundary({
    id: "psgc-prov-702200000",
    psgcCode: "702200000",
    name: "Cebu",
    displayName: "Cebu, Central Visayas",
    subtitle: "Central Visayas",
    tier: "province",
    center: [123.85, 10.35],
    bounds: [
      [123.29, 9.41],
      [124.56, 11.52],
    ],
    geometry: SAMPLE_SQUARE,
    isApproximate: false,
    parents: [],
  });
  assert.ok(cebuList);
  assert.equal(cebuList.supportsDistricts, true);
  assert.equal(cebuList.districtSchemeKind, "congressional");
  assert.equal(cebuList.districtGroups?.length, 10);

  // Metro Manila (NCR) exposes 4 official NCR Districts
  const ncrList = await loadSubdivisionsForBoundary({
    id: "psgc-reg-1300000000",
    psgcCode: "1300000000",
    name: "Metro Manila",
    displayName: "Metro Manila, Philippines",
    subtitle: "Philippines",
    tier: "region",
    center: [121.02, 14.6],
    bounds: [
      [120.9, 14.35],
      [121.13, 14.78],
    ],
    geometry: SAMPLE_SQUARE,
    isApproximate: false,
    parents: [],
  });
  assert.ok(ncrList);
  assert.equal(ncrList.supportsDistricts, true);
  assert.equal(ncrList.districtSchemeKind, "ncr");
  assert.equal(ncrList.districtGroups?.length, 4);
});

test("ph-districts.json cities cover 20 major multi-district cities cleanly and support separate city district color maps", async () => {
  const baseDir = path.dirname(fileURLToPath(import.meta.url));
  const psgcIndex = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-psgc-index.json"), "utf8")
  );
  const districtsIndex = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-districts.json"), "utf8")
  );
  setPsgcIndexForTesting(psgcIndex);
  setDistrictsIndexForTesting(districtsIndex);

  const cities = districtsIndex.cities as Record<
    string,
    { name: string; kind: string; districts: Array<{ id: string; name: string; barangayCodes: string[] }> }
  >;
  assert.ok(cities, "cities map must exist in ph-districts.json");
  assert.equal(Object.keys(cities).length, 20);

  let totalCityBgys = 0;
  for (const [cityCode, rec] of Object.entries(cities)) {
    assert.ok(rec.districts.length >= 2, `${rec.name} must have >= 2 districts`);
    const seen = new Set<string>();
    for (const d of rec.districts) {
      assert.ok(d.barangayCodes.length >= 1, `Empty district ${d.name} in ${rec.name}`);
      for (const bgyCode of d.barangayCodes) {
        assert.equal(seen.has(bgyCode), false, `Duplicate barangay ${bgyCode} in ${rec.name}`);
        seen.add(bgyCode);
      }
    }
    assert.ok(
      psgcIndex.municities.some((m: { code: string }) => m.code === cityCode),
      `Unknown city PSGC code ${cityCode}`
    );
    totalCityBgys += seen.size;
  }
  assert.equal(totalCityBgys, 1243);
  assert.equal(cities["730600000"].districts.length, 2); // Cebu City North & South
  assert.equal(cities["1130700000"].districts.length, 11); // Davao City 11 Admin Districts
  assert.equal(cities["631000000"].districts.length, 7); // Iloilo City 7 Admin Districts
  assert.equal(cities["1381300000"].districts.length, 6); // Quezon City 6 Legislative Districts

  // Province labels take priority over OSM island labels so clicking Cebu/Bohol/Palawan opens the province color map
  assert.ok(
    CLICKABLE_PLACE_LAYER_IDS.indexOf(LAYER_IDS.placeLabelsProvince) <
      CLICKABLE_PLACE_LAYER_IDS.indexOf(LAYER_IDS.placeLabelsIsland)
  );

  // Verify Cebu City builds distinct Barangays vs Districts color maps from its barangay polygons
  const originalFetch = globalThis.fetch;
  const cebuDistrict1Sample = cities["730600000"].districts[0].barangayCodes[0];
  const cebuDistrict2Sample = cities["730600000"].districts[1].barangayCodes[0];
  const mockCebuBgys = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { adm4_psgc: Number(cebuDistrict1Sample), adm4_en: "Apas", geo_level: "Bgy" },
        geometry: {
          type: "Polygon",
          coordinates: [[[123.88, 10.32], [123.90, 10.32], [123.90, 10.34], [123.88, 10.34], [123.88, 10.32]]],
        },
      },
      {
        type: "Feature",
        properties: { adm4_psgc: Number(cebuDistrict2Sample), adm4_en: "Guadalupe", geo_level: "Bgy" },
        geometry: {
          type: "Polygon",
          coordinates: [[[123.88, 10.30], [123.90, 10.30], [123.90, 10.32], [123.88, 10.32], [123.88, 10.30]]],
        },
      },
    ],
  };

  globalThis.fetch = (async () =>
    new Response(JSON.stringify(mockCebuBgys), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;

  try {
    const cebuCityList = await loadSubdivisionsForBoundary({
      id: "psgc-muni-730600000",
      psgcCode: "730600000",
      name: "Cebu City",
      displayName: "Cebu City, Cebu",
      subtitle: "Cebu",
      tier: "city",
      center: [123.89, 10.32],
      bounds: [[123.76, 10.26], [123.93, 10.49]],
      geometry: SAMPLE_SQUARE,
      isApproximate: false,
      parents: [],
    });
    assert.ok(cebuCityList);
    assert.equal(cebuCityList.supportsDistricts, true);
    assert.equal(cebuCityList.districtSchemeKind, "city-legislative");
    assert.equal(cebuCityList.districtGroups?.length, 2);

    const stdMap = await loadSubdivisionMapOverlay(cebuCityList, "standard");
    assert.equal(stdMap.overlay.labels.features.length, 2);
    assert.equal(stdMap.overlay.fills.features[0].properties.isDistrict, false);

    const distMap = await loadSubdivisionMapOverlay(cebuCityList, "districts");
    assert.equal(distMap.overlay.labels.features.length, 2);
    assert.equal(distMap.overlay.fills.features[0].properties.isDistrict, true);
    assert.notEqual(
      distMap.overlay.colorByGroupCode[cebuCityList.districtGroups![0].id],
      distMap.overlay.colorByGroupCode[cebuCityList.districtGroups![1].id]
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("PSA 2024 population dataset covers all 18 regions, 88 provdists, 1642 LGUs, and 42k+ barangays", async () => {
  const baseDir = path.dirname(fileURLToPath(import.meta.url));
  const psgcIndex = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-psgc-index.json"), "utf8")
  );
  const popSummary = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-population-summary.json"), "utf8")
  );
  const reg7Pops = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/population/reg-700000000.json"), "utf8")
  );

  assert.equal(popSummary.censusYear, 2024);
  for (const r of psgcIndex.regions) {
    assert.ok(
      typeof popSummary.regions[r.code] === "number" && popSummary.regions[r.code] > 0,
      `Missing 2024 population for region ${r.name} (${r.code})`
    );
  }
  for (const p of psgcIndex.provdists) {
    assert.ok(
      typeof popSummary.provdists[p.code] === "number" && popSummary.provdists[p.code] > 0,
      `Missing 2024 population for provdist ${p.name} (${p.code})`
    );
  }
  for (const m of psgcIndex.municities) {
    assert.ok(
      typeof popSummary.municities[m.code] === "number" && popSummary.municities[m.code] > 0,
      `Missing 2024 population for municity ${m.name} (${m.code})`
    );
  }

  let totalBarangays = 0;
  for (const r of psgcIndex.regions) {
    const file = path.resolve(baseDir, `../public/data/population/reg-${r.code}.json`);
    assert.equal(existsSync(file), true, `Missing barangay population file for region ${r.code}`);
    const bgyMap = JSON.parse(readFileSync(file, "utf8")) as Record<string, number>;
    totalBarangays += Object.keys(bgyMap).length;
  }
  assert.ok(totalBarangays >= 42_000, `Expected >= 42,000 barangays, got ${totalBarangays}`);

  // Spot check key places from user screenshots
  assert.equal(popSummary.municities["702222000"], 75937); // Dalaguete
  assert.equal(reg7Pops["702222029"], 6612); // Dalaguete Poblacion
  assert.equal(popSummary.municities["701226000"], 33485); // Getafe
  assert.equal(reg7Pops["701226014"], 1658); // Getafe Mahanay
  assert.equal(popSummary.municities["1130700000"], 1848947); // Davao City
  assert.equal(popSummary.municities["1380600000"], 1902590); // City of Manila
  assert.equal(formatPopulation(1848947), "1,848,947");

  // Verify Province -> City/Municipality population propagation
  setPsgcIndexForTesting(psgcIndex);
  setPopulationSummaryForTesting(popSummary);
  setRegionBarangayPopulationsForTesting("700000000", reg7Pops);

  const cebuList = await loadSubdivisionsForBoundary({
    id: "psgc-prov-702200000",
    psgcCode: "702200000",
    name: "Cebu",
    displayName: "Cebu, Central Visayas",
    subtitle: "Central Visayas",
    tier: "province",
    center: [123.85, 10.35],
    bounds: [[123.29, 9.41], [124.56, 11.52]],
    geometry: SAMPLE_SQUARE,
    isApproximate: false,
    parents: [],
  });
  assert.ok(cebuList);
  const dalagueteItem = cebuList.items.find((i) => i.code === "702222000");
  assert.equal(dalagueteItem?.population, 75937);
  assert.ok((cebuList.parentPopulation ?? 0) > 5_000_000);
});

test("hires GeoJSON resolution maps moved NIR/Sulu codes, includes special areas like Manila North Cemetery, and renders parent backdrop beneath fills", async () => {
  // High-res path resolution for standard + NIR/Sulu 2026->2023 code translation
  const dalSpec = resolveHiresGeojsonSpec("municities/medres/bgysubmuns-municity-702222000.0.01.json");
  assert.ok(dalSpec?.hiresUrl.endsWith("/municities/hires/bgysubmuns-municity-702222000.0.1.json"));

  const bacolodSpec = resolveHiresGeojsonSpec("municities/medres/bgysubmuns-municity-1830200000.0.01.json");
  assert.ok(bacolodSpec?.hiresUrl.endsWith("/municities/hires/bgysubmuns-municity-630200000.0.1.json"));
  assert.equal(bacolodSpec?.remap2023To2026?.[0], "18302");

  const suluSpec = resolveHiresGeojsonSpec("provdists/medres/municities-provdist-906600000.0.01.json");
  assert.ok(suluSpec?.hiresUrl.endsWith("/provdists/hires/municities-provdist-1906600000.0.1.json"));

  // Changed regions (NIR) & 2024-new-barangay municipalities (Marawi) stay on latest/medres
  assert.equal(resolveHiresGeojsonSpec("regions/medres/provdists-region-1800000000.0.01.json"), null);
  assert.equal(resolveHiresGeojsonSpec("municities/medres/bgysubmuns-municity-1903617000.0.01.json"), null);

  // Special non-barangay enclaves (geo_level: null) render in neutral stone color without inflating barangay count
  const overlay = buildSubdivisionOverlay(
    [
      {
        code: "1380603063",
        groupCode: "1380603063",
        name: "Barangay 372",
        groupName: "Barangay 372",
        mapLabel: "Barangay 372",
        tier: "barangay",
        geometry: SAMPLE_SQUARE,
        population: 2150,
        groupPopulation: 2150,
      },
      {
        code: "1303901906",
        groupCode: "1303901906",
        name: "Manila North Cemetery",
        groupName: "Manila North Cemetery",
        mapLabel: "Manila North Cemetery",
        tier: "place",
        geometry: {
          type: "Polygon",
          coordinates: [[[120.99, 14.62], [121.0, 14.62], [121.0, 14.63], [120.99, 14.63], [120.99, 14.62]]],
        },
        isSpecialArea: true,
      },
    ],
    { isDistrictMode: false }
  );

  const bgyFeat = overlay.fills.features.find((f) => f.properties.code === "1380603063");
  const cemFeat = overlay.fills.features.find((f) => f.properties.code === "1303901906");
  assert.equal(bgyFeat?.properties.population, 2150);
  assert.equal(cemFeat?.properties.isSpecialArea, true);
  assert.equal(cemFeat?.properties.color, SUBDIVISION_NEUTRAL_AREA_COLOR);
  assert.equal(cemFeat?.properties.population, undefined);

  // Parent backdrop layer sits directly beneath subdivisionOverlayFill
  const style = buildPhilippinesMapStyle({
    contourTileUrl: "https://example.com/{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    showSubdivisionMap: true,
    clickablePlaces: true,
  });
  const backdropIdx = style.layers.findIndex((l) => l.id === LAYER_IDS.subdivisionParentBackdrop);
  const fillIdx = style.layers.findIndex((l) => l.id === LAYER_IDS.subdivisionOverlayFill);
  assert.ok(backdropIdx > 0 && backdropIdx < fillIdx);
});

test("clicking a district loads encompassing barangays and builds a labeled pastel barangay overlay for both city and provincial districts", async () => {
  const baseDir = path.dirname(fileURLToPath(import.meta.url));
  const psgcIndex = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-psgc-index.json"), "utf8")
  );
  const popSummary = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/ph-population-summary.json"), "utf8")
  );
  const reg7Pops = JSON.parse(
    readFileSync(path.resolve(baseDir, "../public/data/population/reg-700000000.json"), "utf8")
  );
  setPsgcIndexForTesting(psgcIndex);
  setPopulationSummaryForTesting(popSummary);
  setRegionBarangayPopulationsForTesting("700000000", reg7Pops);

  // 1. City District: returns already-loaded barangays instantaneously
  const cityGroup = {
    id: "cebu-city-d1",
    name: "North District (1st)",
    tag: "1st Dist.",
    memberItems: [
      {
        code: "730600004",
        name: "Apas",
        tier: "barangay" as const,
        levelTag: "BRGY",
        center: [123.9, 10.34] as [number, number],
        bounds: [[123.89, 10.33], [123.91, 10.35]] as [[number, number], [number, number]],
        geometry: SAMPLE_SQUARE,
        population: 26866,
      },
    ],
    center: [123.9, 10.34] as [number, number],
    bounds: [[123.89, 10.33], [123.91, 10.35]] as [[number, number], [number, number]],
    population: 26866,
  };
  const cityList = {
    parentCode: "730600000",
    parentName: "Cebu City",
    parentTier: "city" as const,
    parentParents: [],
    childLabel: "Barangays",
    items: cityGroup.memberItems,
    supportsDistricts: true,
    districtGroups: [cityGroup],
  };

  const cityRes = await loadBarangaysForDistrict(cityGroup, cityList);
  assert.equal(cityRes.barangays.length, 1);
  assert.equal(cityRes.barangays[0].name, "Apas");
  const cityOverlay = buildDistrictBarangaysOverlay(cityGroup, cityRes.barangays);
  assert.equal(cityOverlay.overlay.fills.features.length, 1);
  assert.equal(cityOverlay.overlay.fills.features[0].properties.isDistrict, false);
  assert.equal(cityOverlay.overlay.fills.features[0].properties.parentLabel, "North District (1st)");
  assert.equal(cityOverlay.overlay.fills.features[0].properties.population, 26866);

  // 2. Provincial District: fetches barangays across constituent municipalities with parentMuniName & 2024 PSA pop
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              adm4_psgc: 702222029,
              adm4_en: "Poblacion",
              geo_level: "Bgy",
            },
            geometry: SAMPLE_SQUARE,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )) as typeof fetch;

  try {
    const provGroup = {
      id: "cebu-2nd",
      name: "2nd District",
      tag: "2nd Dist.",
      memberItems: [
        {
          code: "702222000",
          name: "Dalaguete",
          tier: "municipality" as const,
          levelTag: "MUN",
          center: [123.53, 9.76] as [number, number],
          bounds: [[123.45, 9.7], [123.55, 9.85]] as [[number, number], [number, number]],
          population: 75937,
        },
      ],
      center: [123.53, 9.76] as [number, number],
      bounds: [[123.45, 9.7], [123.55, 9.85]] as [[number, number], [number, number]],
      population: 75937,
    };
    const provList = {
      parentCode: "702200000",
      parentName: "Cebu",
      parentTier: "province" as const,
      parentParents: [],
      childLabel: "Cities & Municipalities",
      items: provGroup.memberItems,
      supportsDistricts: true,
      districtGroups: [provGroup],
    };

    const provRes = await loadBarangaysForDistrict(provGroup, provList);
    assert.equal(provRes.barangays.length, 1);
    assert.equal(provRes.barangays[0].name, "Poblacion");
    assert.equal(provRes.barangays[0].parentMuniName, "Dalaguete");
    assert.equal(provRes.barangays[0].population, 6612);

    const provOverlay = buildDistrictBarangaysOverlay(provGroup, provRes.barangays);
    assert.equal(
      provOverlay.overlay.fills.features[0].properties.parentLabel,
      "Dalaguete · 2nd District"
    );
    assert.equal(provOverlay.overlay.fills.features[0].properties.population, 6612);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("national relief keeps city labels on small screens and defers street rasters", () => {
  const style = buildPhilippinesMapStyle({
    contourTileUrl: "https://example.com/{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    showSubdivisionMap: true,
    clickablePlaces: true,
  });
  const layers = new Map(style.layers.map(layer => [layer.id, layer]));
  assert.ok(layers.has(LAYER_IDS.placeLabelsCity));
  assert.ok((layers.get(LAYER_IDS.placeLabelsCity)?.minzoom ?? 0) <= PH_MIN_ZOOM);
  assert.ok((layers.get(LAYER_IDS.darkTopo)?.minzoom ?? 0) > 6);
  assert.equal(layers.get("relief-water")?.source, layers.get(LAYER_IDS.placeLabelsCity)?.source);
});

test("map place labels assign distinct color codes for provinces, cities, towns, and barangays, with plain white for landmarks", () => {
  const style = buildPhilippinesMapStyle({
    contourTileUrl: "https://example.com/{z}/{x}/{y}",
    basemap: "dark-topo",
    unit: "m",
    exaggeration: 1.5,
    showTerrain: true,
    showContours: true,
    showSpotBadges: true,
    showBuildings: true,
    showSubdivisionMap: true,
    clickablePlaces: true,
  });

  const getTextColor = (id: string) =>
    (style.layers.find((l) => l.id === id) as { paint?: Record<string, unknown> } | undefined)
      ?.paint?.["text-color"];

  assert.equal(getTextColor(LAYER_IDS.placeLabelsProvince), MAP_PLACE_LABEL_COLORS.province);
  assert.equal(getTextColor(LAYER_IDS.provincesOnlyLabels), MAP_PLACE_LABEL_COLORS.province);
  assert.equal(getTextColor(LAYER_IDS.placeLabelsCity), MAP_PLACE_LABEL_COLORS.city);
  assert.equal(getTextColor(LAYER_IDS.officialCityLabels), MAP_PLACE_LABEL_COLORS.city);
  assert.equal(getTextColor(LAYER_IDS.placeLabelsTown), MAP_PLACE_LABEL_COLORS.municipality);
  assert.equal(getTextColor(LAYER_IDS.placeLabelsBarangay), MAP_PLACE_LABEL_COLORS.barangay);
  assert.equal(getTextColor(LAYER_IDS.officialBarangayLabels), MAP_PLACE_LABEL_COLORS.barangay);
  assert.equal(getTextColor(LAYER_IDS.placeLabelsIsland), "#ffffff");

  // Every administrative tier and landmarks must have a distinct color
  const uniqueColors = new Set(Object.values(MAP_PLACE_LABEL_COLORS));
  assert.equal(uniqueColors.size, 5);
  assert.equal(getPlaceTierColor("city"), MAP_PLACE_LABEL_COLORS.city);
  assert.equal(getPlaceTierColor("barangay"), MAP_PLACE_LABEL_COLORS.barangay);
  assert.equal(getPlaceTierColor("island"), "#ffffff");
  assert.equal(getPlaceTierColor("place"), "#ffffff");
});

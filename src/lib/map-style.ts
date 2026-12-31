import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import {
  DARK_TOPO_BASE_TILES,
  DARK_TOPO_REFERENCE_TILES,
  ESRI_WORLD_IMAGERY_TILES,
  METERS_TO_FEET,
  OPENFREEMAP_TILEJSON_URL,
  PH_CONTOUR_THRESHOLDS,
  type AnalysisMode,
  type BasemapId,
  type ElevationUnit,
  type FloodSubMode,
  type PlaceLabelsMode,
} from "./ph-presets";
import { SMOOTH_TERRARIUM_URL } from "./smooth-terrarium";
import { buildFloodOverlayTileUrl, DEFAULT_FLOOD_DEPTH_M } from "./flood-overlay";
import {
  buildUrbanHeatTileUrl,
  DEFAULT_BASELINE_ELEV_M,
  DEFAULT_BASELINE_TEMP_C,
} from "./urban-heat";
import { PH_PROVINCE_LABELS_GEOJSON } from "./ph-provinces";
import type { PlaceTier } from "./place-tier";

const EMPTY_GEOJSON_COLLECTION: FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

/**
 * Distinct cartographic label color codes by administrative tier,
 * with plain white reserved for islands, roads, landmarks, and non-admin labels.
 */
export const MAP_PLACE_LABEL_COLORS = {
  province: "#f2d5a1",
  city: "#e1f4f6",
  municipality: "#c8e2c2",
  barangay: "#edc6b5",
  landmark: "#ffffff", // Plain white for landmarks, islands, roads, etc.
} as const;

export function getPlaceTierColor(tier: PlaceTier): string {
  switch (tier) {
    case "region":
    case "province":
      return MAP_PLACE_LABEL_COLORS.province;
    case "city":
      return MAP_PLACE_LABEL_COLORS.city;
    case "municipality":
      return MAP_PLACE_LABEL_COLORS.municipality;
    case "barangay":
      return MAP_PLACE_LABEL_COLORS.barangay;
    default:
      return MAP_PLACE_LABEL_COLORS.landmark;
  }
}

export const LAYER_IDS = {
  darkTopo: "basemap-dark-topo",
  esriSatellite: "basemap-esri-satellite",
  referenceLabels: "basemap-reference-labels",
  hillshade: "terrain-hillshade",
  floodOverlay: "analysis-flood-overlay",
  urbanHeatOverlay: "analysis-urban-heat-overlay",
  adminBoundariesSubtle: "admin-boundaries-subtle",
  officialBarangayBorders: "official-barangay-borders",
  contoursMinor: "contours-minor",
  contoursMajor: "contours-major",
  subdivisionParentBackdrop: "subdivision-parent-backdrop",
  subdivisionOverlayFill: "subdivision-overlay-fill",
  subdivisionOverlayInternalBorder: "subdivision-overlay-internal-border",
  subdivisionOverlayOuterBorder: "subdivision-overlay-outer-border",
  selectedParentFill: "selected-parent-fill",
  selectedParentOutlineCasing: "selected-parent-outline-casing",
  selectedParentOutline: "selected-parent-outline",
  selectedPlaceFill: "selected-place-fill",
  selectedPlaceOutlineCasing: "selected-place-outline-casing",
  selectedPlaceOutline: "selected-place-outline",
  buildings3d: "buildings-3d",
  userLocationAccuracyFill: "user-location-accuracy-fill",
  userLocationAccuracyStroke: "user-location-accuracy-stroke",
  userLocationHalo: "user-location-halo",
  userLocationDot: "user-location-dot",
  waterLabels: "context-water-labels",
  roadLabels: "context-road-labels",
  contourLabels: "contour-labels",
  placeLabelsIsland: "place-labels-island",
  placeLabelsProvince: "place-labels-province",
  provincesOnlyLabels: "provinces-only-labels",
  placeLabelsTown: "place-labels-town",
  placeLabelsCity: "place-labels-city",
  officialCityLabels: "official-city-labels",
  placeLabelsBarangay: "place-labels-barangay",
  officialBarangayLabels: "official-barangay-labels",
  subdivisionOverlayLabels: "subdivision-overlay-labels",
  spotElevationBadges: "spot-elevation-badges",
} as const;

export const CLICKABLE_PLACE_LAYER_IDS = [
  LAYER_IDS.officialBarangayLabels,
  LAYER_IDS.officialCityLabels,
  LAYER_IDS.provincesOnlyLabels,
  LAYER_IDS.placeLabelsBarangay,
  LAYER_IDS.placeLabelsTown,
  LAYER_IDS.placeLabelsCity,
  LAYER_IDS.placeLabelsProvince,
  LAYER_IDS.placeLabelsIsland,
] as const;

export const NON_BARANGAY_PLACE_LAYER_IDS = [
  "overview-seas",
  LAYER_IDS.waterLabels,
  LAYER_IDS.roadLabels,
  LAYER_IDS.placeLabelsIsland,
  LAYER_IDS.placeLabelsProvince,
  LAYER_IDS.placeLabelsTown,
  LAYER_IDS.placeLabelsCity,
  LAYER_IDS.placeLabelsBarangay,
] as const;

export const OFFICIAL_BARANGAY_ONLY_LAYER_IDS = [
  LAYER_IDS.officialBarangayBorders,
  LAYER_IDS.officialBarangayLabels,
] as const;

export const SUBDIVISION_OVERLAY_LAYER_IDS = [
  LAYER_IDS.subdivisionParentBackdrop,
  LAYER_IDS.subdivisionOverlayFill,
  LAYER_IDS.subdivisionOverlayInternalBorder,
  LAYER_IDS.subdivisionOverlayOuterBorder,
  LAYER_IDS.subdivisionOverlayLabels,
] as const;

export const PLACE_MODE_LAYER_IDS = [
  LAYER_IDS.adminBoundariesSubtle,
  ...NON_BARANGAY_PLACE_LAYER_IDS,
  LAYER_IDS.provincesOnlyLabels,
  LAYER_IDS.officialCityLabels,
  ...OFFICIAL_BARANGAY_ONLY_LAYER_IDS,
] as const;

export interface PlaceLayerVisibilityMap {
  referenceLabels: "visible" | "none";
  adminBoundaries: "visible" | "none";
  allModeLayers: "visible" | "none";
  provincesOnly: "visible" | "none";
  citiesOnly: "visible" | "none";
  barangaysOnly: "visible" | "none";
}

export function getPlaceLayerVisibility(mode: PlaceLabelsMode): PlaceLayerVisibilityMap {
  return {
    referenceLabels: "none",
    adminBoundaries: "visible",
    allModeLayers: mode === "all" ? "visible" : "none",
    provincesOnly: mode === "provinces" ? "visible" : "none",
    citiesOnly: mode === "cities" ? "visible" : "none",
    barangaysOnly: mode === "barangays" ? "visible" : "none",
  };
}

export const SOURCE_IDS = {
  darkTopo: "dark-topo",
  esriSatellite: "esri-satellite",
  referenceLabels: "reference-labels",
  terrainDem: "terrain-dem",
  hillshadeDem: "hillshade-dem",
  floodOverlay: "flood-aware-overlay",
  urbanHeatOverlay: "urban-heat-overlay",
  contours: "contours",
  buildings: "openfreemap-buildings",
  phProvinces: "ph-provinces",
  officialCityLabels: "official-city-labels",
  officialBarangayBorders: "official-barangay-borders",
  officialBarangayLabels: "official-barangay-labels",
  selectedParentBoundary: "selected-parent-boundary",
  selectedPlaceBoundary: "selected-place-boundary",
  subdivisionParentBackdrop: "subdivision-parent-backdrop",
  subdivisionOverlayFills: "subdivision-overlay-fills",
  subdivisionOverlayOuterBorders: "subdivision-overlay-outer-borders",
  subdivisionOverlayInternalBorders: "subdivision-overlay-internal-borders",
  subdivisionOverlayLabels: "subdivision-overlay-labels",
  userLocationAccuracy: "user-location-accuracy",
  userLocation: "user-location",
  spotElevations: "spot-elevations",
} as const;

export function getBuildingsColorExpression(basemap: BasemapId): ExpressionSpecification {
  if (basemap === "satellite") {
    return [
      "interpolate",
      ["linear"],
      ["coalesce", ["get", "render_height"], 8],
      0,
      "#cfc8bc",
      25,
      "#ded8cc",
      80,
      "#eae4d8",
      180,
      "#f5f0e6",
    ];
  }

  return [
    "interpolate",
    ["linear"],
    ["coalesce", ["get", "render_height"], 8],
    0,
    "#282724",
    25,
    "#3a3731",
    80,
    "#575045",
    180,
    "#85745e",
  ];
}

export const SPOT_BADGE_IMAGE_ID = "spot-elevation-tag";

export function getContourLabelExpression(unit: ElevationUnit): ExpressionSpecification {
  if (unit === "ft") {
    return [
      "concat",
      ["to-string", ["round", ["*", ["get", "ele"], METERS_TO_FEET]]],
      "ft",
    ];
  }
  return ["concat", ["to-string", ["round", ["get", "ele"]]], "m"];
}

export function getSpotLabelExpression(unit: ElevationUnit): ExpressionSpecification {
  return unit === "ft" ? ["get", "labelFt"] : ["get", "labelM"];
}

/**
 * Crisp matte survey elevation tag with warm ochre hairline border
 * for MapLibre symbol layers (`icon-text-fit: "both"`).
 */
export function createSpotBadgeImage(): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const width = 96;
  const height = 38;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    return { width, height, data: new Uint8Array(width * height * 4) };
  }

  const r = 3;
  const pad = 2;

  ctx.clearRect(0, 0, width, height);

  // Matte obsidian survey tag fill
  ctx.beginPath();
  ctx.roundRect(pad, pad, width - pad * 2, height - pad * 2, r);
  ctx.fillStyle = "rgba(17, 17, 15, 0.92)";
  ctx.fill();

  // Warm cartographic ochre hairline border
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(212, 149, 90, 0.85)";
  ctx.stroke();

  const imgData = ctx.getImageData(0, 0, width, height);
  return {
    width,
    height,
    data: new Uint8Array(imgData.data.buffer),
  };
}

interface BuildStyleParams {
  contourTileUrl: string;
  basemap: BasemapId;
  unit: ElevationUnit;
  exaggeration: number;
  showTerrain: boolean;
  showContours: boolean;
  showSpotBadges: boolean;
  showBuildings: boolean;
  showSubdivisionMap?: boolean;
  clickablePlaces: boolean;
  barangaysOnly?: boolean;
  placeLabelsMode?: PlaceLabelsMode;
  analysisMode?: AnalysisMode;
  floodSubMode?: FloodSubMode;
  floodDepthMeters?: number;
  overlayOpacity?: number;
  heatBaselineTempC?: number;
  heatBaselineElevM?: number;
}

export function buildPhilippinesMapStyle({
  contourTileUrl,
  basemap,
  unit,
  exaggeration,
  showTerrain,
  showContours,
  showSpotBadges,
  showBuildings,
  showSubdivisionMap = true,
  clickablePlaces,
  barangaysOnly = false,
  placeLabelsMode,
  analysisMode = "off",
  floodSubMode = "rise",
  floodDepthMeters = DEFAULT_FLOOD_DEPTH_M,
  overlayOpacity = 0.78,
  heatBaselineTempC = DEFAULT_BASELINE_TEMP_C,
  heatBaselineElevM = DEFAULT_BASELINE_ELEV_M,
}: BuildStyleParams): StyleSpecification {
  const isSatellite = basemap === "satellite";
  const contourVisibility = showContours ? "visible" : "none";
  const spotVisibility = showSpotBadges ? "visible" : "none";
  const buildingsVisibility = showBuildings ? "visible" : "none";
  const subdivisionOverlayVisibility = showSubdivisionMap ? "visible" : "none";
  const floodVisibility = analysisMode === "flood" ? "visible" : "none";
  const heatVisibility = analysisMode === "heat" ? "visible" : "none";
  const clampedOverlayOpacity = Math.max(0.15, Math.min(1, overlayOpacity));
  const resolvedMode: PlaceLabelsMode =
    placeLabelsMode ?? (barangaysOnly ? "barangays" : "all");
  const placeVis = getPlaceLayerVisibility(resolvedMode);
  const placesVisibility = clickablePlaces ? placeVis.adminBoundaries : "none";
  const nonBarangayVisibility = clickablePlaces ? placeVis.allModeLayers : "none";
  const officialBarangayVisibility = clickablePlaces ? placeVis.barangaysOnly : "none";
  const referenceLabelsVisibility = clickablePlaces ? placeVis.referenceLabels : "visible";

  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    light: {
      anchor: "viewport",
      color: "#fff8eb",
      intensity: 0.36,
      position: [1.15, 210, 35],
    },
    sky: {
      "sky-color": "#071722",
      "sky-horizon-blend": 0.42,
      "horizon-color": "#183642",
      "horizon-fog-blend": 0.62,
      "fog-color": "#102832",
      "fog-ground-blend": 0.68,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 5, 0.72, 12, 0.38],
    },
    sources: {
      "overview-seas": {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: [
              { name: "Philippine Sea", coordinates: [126.45, 15.7] },
            { name: "Sulu Sea", coordinates: [120.6, 8.7] },
            { name: "Luzon Strait", coordinates: [120.4, 20.9] },
          ].map(({ name, coordinates }) => ({
            type: "Feature",
            properties: { name },
            geometry: { type: "Point", coordinates },
          })),
        },
      },
      [SOURCE_IDS.darkTopo]: {
        type: "raster",
        tiles: DARK_TOPO_BASE_TILES,
        tileSize: 256,
        attribution: "Esri Dark Gray Canvas",
        maxzoom: 16,
      },
      [SOURCE_IDS.esriSatellite]: {
        type: "raster",
        tiles: ESRI_WORLD_IMAGERY_TILES,
        tileSize: 256,
        attribution: "Esri World Imagery",
        maxzoom: 18,
      },
      [SOURCE_IDS.referenceLabels]: {
        type: "raster",
        tiles: DARK_TOPO_REFERENCE_TILES,
        tileSize: 256,
        maxzoom: 16,
      },
      [SOURCE_IDS.terrainDem]: {
        type: "raster-dem",
        tiles: [SMOOTH_TERRARIUM_URL],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 12,
        bounds: [114.5, 3.8, 128.5, 22.0],
      },
      [SOURCE_IDS.hillshadeDem]: {
        type: "raster-dem",
        tiles: [SMOOTH_TERRARIUM_URL],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 12,
        bounds: [114.5, 3.8, 128.5, 22.0],
      },
      [SOURCE_IDS.floodOverlay]: {
        type: "raster",
        tiles: [buildFloodOverlayTileUrl(floodSubMode, floodDepthMeters)],
        tileSize: 256,
        maxzoom: 12,
        bounds: [114.5, 3.8, 128.5, 22.0],
      },
      [SOURCE_IDS.urbanHeatOverlay]: {
        type: "raster",
        tiles: [buildUrbanHeatTileUrl(heatBaselineTempC, heatBaselineElevM)],
        tileSize: 256,
        maxzoom: 12,
        bounds: [114.5, 3.8, 128.5, 22.0],
      },
      [SOURCE_IDS.contours]: {
        type: "vector",
        tiles: [contourTileUrl],
        minzoom: 9,
        maxzoom: 15,
        bounds: [114.5, 3.8, 128.5, 22.0],
      },
      [SOURCE_IDS.buildings]: {
        type: "vector",
        url: OPENFREEMAP_TILEJSON_URL,
      },
      [SOURCE_IDS.phProvinces]: {
        type: "geojson",
        data: PH_PROVINCE_LABELS_GEOJSON,
      },
      [SOURCE_IDS.officialCityLabels]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.officialBarangayBorders]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.officialBarangayLabels]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.selectedParentBoundary]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.selectedPlaceBoundary]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.subdivisionParentBackdrop]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.subdivisionOverlayFills]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.subdivisionOverlayOuterBorders]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.subdivisionOverlayInternalBorders]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.subdivisionOverlayLabels]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.userLocationAccuracy]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.userLocation]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
      [SOURCE_IDS.spotElevations]: {
        type: "geojson",
        data: EMPTY_GEOJSON_COLLECTION,
      },
    },
    terrain: showTerrain
      ? {
          source: SOURCE_IDS.terrainDem,
          exaggeration,
        }
      : undefined,
    layers: [
      {
        id: "relief-land",
        type: "background",
        paint: {
          "background-color": "#769581",
        },
      },
      {
        id: LAYER_IDS.darkTopo,
        type: "raster",
        // The national view already has coastlines and relief. Fetch road detail at regional scale.
        minzoom: 7,
        source: SOURCE_IDS.darkTopo,
        layout: {
          visibility: isSatellite ? "none" : "visible",
        },
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0, 8, 0.24, 12, 0.34, 16, 0.52],
          "raster-brightness-min": 0.03,
          "raster-brightness-max": 0.86,
          "raster-contrast": 0.14,
          "raster-saturation": -0.35,
        },
      },
      {
        // Reuse OpenFreeMap polygons below imagery so satellite switches cover both fills.
        id: "relief-woodland",
        type: "fill",
        source: SOURCE_IDS.buildings,
        "source-layer": "landcover",
        minzoom: 7,
        filter: ["==", ["get", "class"], "wood"],
        paint: {
          "fill-color": "#174638",
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0, 9, 0.52, 14, 0.38],
        },
      },
      {
        id: "relief-water",
        type: "fill",
        source: SOURCE_IDS.buildings,
        "source-layer": "water",
        paint: {
          "fill-color": ["match", ["get", "class"], "ocean", "#071c2b", "#113846"],
        },
      },
      {
        id: LAYER_IDS.esriSatellite,
        type: "raster",
        source: SOURCE_IDS.esriSatellite,
        layout: {
          visibility: isSatellite ? "visible" : "none",
        },
        paint: {
          "raster-saturation": -0.08,
          "raster-contrast": 0.06,
        },
      },
      {
        id: LAYER_IDS.hillshade,
        type: "hillshade",
        source: SOURCE_IDS.hillshadeDem,
        paint: {
          "hillshade-exaggeration": isSatellite ? 0.34 : 0.78,
          "hillshade-illumination-direction": 315,
          "hillshade-shadow-color": "#061d1b",
          "hillshade-highlight-color": isSatellite ? "#f5ebd6" : "#fff1cf",
          "hillshade-accent-color": "#193e32",
        },
      },
      // Analytical overlays sit above basemap/hillshade and below boundaries, 3D buildings, and labels
      {
        id: LAYER_IDS.floodOverlay,
        type: "raster",
        source: SOURCE_IDS.floodOverlay,
        layout: {
          visibility: floodVisibility,
        },
        paint: {
          "raster-opacity": clampedOverlayOpacity,
          "raster-fade-duration": 120,
        },
      },
      {
        id: LAYER_IDS.urbanHeatOverlay,
        type: "raster",
        source: SOURCE_IDS.urbanHeatOverlay,
        layout: {
          visibility: heatVisibility,
        },
        paint: {
          "raster-opacity": clampedOverlayOpacity,
          "raster-fade-duration": 150,
        },
      },
      {
        id: LAYER_IDS.referenceLabels,
        type: "raster",
        source: SOURCE_IDS.referenceLabels,
        layout: {
          visibility: referenceLabelsVisibility,
        },
        paint: {
          "raster-opacity": isSatellite ? 0.58 : 0.72,
        },
      },
      // Subtle administrative borders when interactive places are active
      {
        id: LAYER_IDS.adminBoundariesSubtle,
        type: "line",
        source: SOURCE_IDS.buildings,
        "source-layer": "boundary",
        filter: [
          "all",
          ["!=", ["get", "maritime"], 1],
          ["<=", ["coalesce", ["get", "admin_level"], 99], 10],
        ],
        layout: {
          visibility: placesVisibility,
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": isSatellite
            ? "rgba(243, 237, 225, 0.3)"
            : "rgba(237, 231, 219, 0.2)",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5,
            0.6,
            10,
            0.9,
            14,
            1.15,
          ],
          "line-dasharray": [3, 2.5],
        },
      },
      // Official PSA PSGC barangay borders when Barangays Only mode is enabled
      {
        id: LAYER_IDS.officialBarangayBorders,
        type: "line",
        source: SOURCE_IDS.officialBarangayBorders,
        minzoom: 10.5,
        layout: {
          visibility: officialBarangayVisibility,
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": isSatellite
            ? "rgba(243, 229, 207, 0.42)"
            : "rgba(216, 154, 94, 0.34)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 0.85, 14, 1.35],
          "line-dasharray": [3, 2],
        },
      },
      // Minor contour lines (engraved topo parchment tone)
      {
        id: LAYER_IDS.contoursMinor,
        type: "line",
        source: SOURCE_IDS.contours,
        "source-layer": "contours",
        minzoom: 9,
        filter: ["all", ["==", ["get", "level"], 0], [">", ["get", "ele"], 0]],
        layout: {
          visibility: contourVisibility,
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": isSatellite
            ? "rgba(248, 236, 206, 0.38)"
            : "rgba(222, 198, 164, 0.24)",
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.28, 13, 0.68, 15, 0.85],
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.45, 13, 0.7, 15, 0.9],
        },
      },
      // Major index contour lines (warm ochre)
      {
        id: LAYER_IDS.contoursMajor,
        type: "line",
        source: SOURCE_IDS.contours,
        "source-layer": "contours",
        minzoom: 9,
        filter: ["all", [">", ["get", "level"], 0], [">", ["get", "ele"], 0]],
        layout: {
          visibility: contourVisibility,
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": isSatellite
            ? "rgba(242, 198, 118, 0.88)"
            : "rgba(216, 154, 94, 0.76)",
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.42, 13, 0.72, 15, 0.86],
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.75, 13, 1.05, 15, 1.3],
        },
      },
      // Neutral cartographic backdrop filling any unsubdivided park/forestland/reclaimed area inside the parent boundary
      {
        id: LAYER_IDS.subdivisionParentBackdrop,
        type: "fill",
        source: SOURCE_IDS.subdivisionParentBackdrop,
        layout: {
          visibility: subdivisionOverlayVisibility,
        },
        paint: {
          "fill-color": "#d3d5d6",
          "fill-opacity": isSatellite ? 0.62 : 0.78,
        },
      },
      // Pastel political subdivision choropleth overlay (draped over 3D terrain)
      {
        id: LAYER_IDS.subdivisionOverlayFill,
        type: "fill",
        source: SOURCE_IDS.subdivisionOverlayFills,
        layout: {
          visibility: subdivisionOverlayVisibility,
        },
        paint: {
          "fill-color": ["get", "color"],
          "fill-outline-color": ["get", "color"],
          "fill-opacity": isSatellite ? 0.72 : 0.88,
        },
      },
      // Subtle dashed internal town lines inside grouped districts
      {
        id: LAYER_IDS.subdivisionOverlayInternalBorder,
        type: "line",
        source: SOURCE_IDS.subdivisionOverlayInternalBorders,
        layout: {
          visibility: subdivisionOverlayVisibility,
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "rgba(38, 38, 36, 0.28)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.5, 10, 0.7, 14, 0.9],
          "line-dasharray": [2.5, 2],
        },
      },
      // Crisp dark political map borders separating subdivisions / districts
      {
        id: LAYER_IDS.subdivisionOverlayOuterBorder,
        type: "line",
        source: SOURCE_IDS.subdivisionOverlayOuterBorders,
        layout: {
          visibility: subdivisionOverlayVisibility,
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "rgba(42, 42, 40, 0.8)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.95, 10, 1.35, 14, 1.75],
        },
      },
      // Enclosing parent city/province context boundary (green outline for spatial perspective)
      {
        id: LAYER_IDS.selectedParentFill,
        type: "fill",
        source: SOURCE_IDS.selectedParentBoundary,
        paint: {
          "fill-color": "#38b87c",
          "fill-opacity": isSatellite ? 0.07 : 0.055,
        },
      },
      {
        id: LAYER_IDS.selectedParentOutlineCasing,
        type: "line",
        source: SOURCE_IDS.selectedParentBoundary,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "rgba(12, 12, 10, 0.85)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 3.6, 11, 4.6, 16, 5.4],
          "line-blur": 1.0,
        },
      },
      {
        id: LAYER_IDS.selectedParentOutline,
        type: "line",
        source: SOURCE_IDS.selectedParentBoundary,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#42c987",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.8, 11, 2.3, 16, 2.8],
        },
      },
      // Google Maps-style highlighted region polygon fill (draped over 3D terrain)
      {
        id: LAYER_IDS.selectedPlaceFill,
        type: "fill",
        source: SOURCE_IDS.selectedPlaceBoundary,
        paint: {
          "fill-color": "#e85d4a",
          "fill-opacity": isSatellite ? 0.21 : 0.17,
        },
      },
      // High-contrast dark casing behind the highlighted boundary outline
      {
        id: LAYER_IDS.selectedPlaceOutlineCasing,
        type: "line",
        source: SOURCE_IDS.selectedPlaceBoundary,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "rgba(12, 12, 10, 0.88)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 4.2, 11, 5.4, 16, 6.4],
          "line-blur": 1.1,
        },
      },
      // Crisp coral-red solid border for exact administrative region boundaries
      {
        id: LAYER_IDS.selectedPlaceOutline,
        type: "line",
        source: SOURCE_IDS.selectedPlaceBoundary,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#f26b55",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 2.0, 11, 2.6, 16, 3.2],
        },
      },
      // 3D extruded architectural buildings (OpenFreeMap OSM building footprints)
      {
        id: LAYER_IDS.buildings3d,
        type: "fill-extrusion",
        source: SOURCE_IDS.buildings,
        "source-layer": "building",
        minzoom: 13.5,
        filter: ["!=", ["get", "hide_3d"], true],
        layout: {
          visibility: buildingsVisibility,
        },
        paint: {
          "fill-extrusion-color": getBuildingsColorExpression(basemap),
          "fill-extrusion-height": [
            "interpolate",
            ["linear"],
            ["zoom"],
            13.5,
            0,
            14.3,
            ["coalesce", ["get", "render_height"], 8],
          ],
          "fill-extrusion-base": [
            "interpolate",
            ["linear"],
            ["zoom"],
            13.5,
            0,
            14.3,
            ["coalesce", ["get", "render_min_height"], 0],
          ],
          "fill-extrusion-opacity": isSatellite ? 0.8 : 0.88,
          "fill-extrusion-vertical-gradient": true,
        },
      },
      // Live GPS accuracy circle & user location beacon
      {
        id: LAYER_IDS.userLocationAccuracyFill,
        type: "fill",
        source: SOURCE_IDS.userLocationAccuracy,
        paint: {
          "fill-color": "#3ba7d9",
          "fill-opacity": 0.14,
        },
      },
      {
        id: LAYER_IDS.userLocationAccuracyStroke,
        type: "line",
        source: SOURCE_IDS.userLocationAccuracy,
        paint: {
          "line-color": "rgba(59, 167, 217, 0.55)",
          "line-width": 1.2,
        },
      },
      {
        id: LAYER_IDS.userLocationHalo,
        type: "circle",
        source: SOURCE_IDS.userLocation,
        paint: {
          "circle-radius": 16,
          "circle-color": "#3ba7d9",
          "circle-opacity": 0.28,
          "circle-blur": 0.55,
          "circle-pitch-alignment": "map",
        },
      },
      {
        id: LAYER_IDS.userLocationDot,
        type: "circle",
        source: SOURCE_IDS.userLocation,
        paint: {
          "circle-radius": 6.5,
          "circle-color": "#3ba7d9",
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#f7f2e8",
          "circle-pitch-alignment": "viewport",
        },
      },
      // Major contour elevation labels
      {
        id: LAYER_IDS.contourLabels,
        type: "symbol",
        source: SOURCE_IDS.contours,
        "source-layer": "contours",
        minzoom: 11,
        filter: ["all", [">", ["get", "level"], 0], [">", ["get", "ele"], 0]],
        layout: {
          visibility: contourVisibility,
          "symbol-placement": "line",
          "symbol-spacing": 540,
          "text-field": getContourLabelExpression(unit),
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 9.5, 9.5, 13, 11, 15, 12],
          "text-max-angle": 25,
          "text-padding": 18,
        },
        paint: {
          "text-color": isSatellite ? "#f7e6bd" : "#ead7b8",
          "text-halo-color": "rgba(15, 15, 13, 0.94)",
          "text-halo-width": 1.6,
          "text-halo-blur": 0.3,
        },
      },
      // Non-clickable water & road context labels (replaces Esri reference raster when clickable places is ON)
      {
        id: "overview-seas",
        type: "symbol",
        source: "overview-seas",
        maxzoom: 6.5,
        layout: {
          visibility: nonBarangayVisibility,
          "text-field": ["upcase", ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-letter-spacing": 0.24,
          "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10, 6, 13],
          "text-padding": 10,
          "text-max-width": 9,
        },
        paint: {
          "text-color": "#8eb5c4",
          "text-halo-color": "#071c2b",
          "text-halo-width": 1,
        },
      },
      {
        id: LAYER_IDS.waterLabels,
        type: "symbol",
        source: SOURCE_IDS.buildings,
        "source-layer": "water_name",
        minzoom: 6.5,
        layout: {
          visibility: nonBarangayVisibility,
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 5.5, 10, 10, 11.5, 14, 12],
          "text-letter-spacing": 0.14,
          "text-padding": 22,
          "text-max-width": 8,
        },
        paint: {
          "text-color": isSatellite
            ? "rgba(255, 255, 255, 0.8)"
            : "rgba(164, 206, 219, 0.84)",
          "text-halo-color": "rgba(12, 13, 14, 0.88)",
          "text-halo-width": 1.3,
        },
      },
      {
        id: LAYER_IDS.roadLabels,
        type: "symbol",
        source: SOURCE_IDS.buildings,
        "source-layer": "transportation_name",
        minzoom: 13,
        layout: {
          visibility: nonBarangayVisibility,
          "symbol-placement": "line",
          "symbol-spacing": 320,
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 13, 9.5, 16, 11.5],
          "text-max-angle": 30,
        },
        paint: {
          "text-color": isSatellite
            ? "rgba(255, 255, 255, 0.92)"
            : "rgba(255, 255, 255, 0.86)",
          "text-halo-color": "rgba(14, 14, 12, 0.92)",
          "text-halo-width": 1.4,
        },
      },
      // Clickable Islands & Landmarks (plain white)
      {
        id: LAYER_IDS.placeLabelsIsland,
        type: "symbol",
        source: SOURCE_IDS.buildings,
        "source-layer": "place",
        minzoom: 8,
        maxzoom: 13.5,
        filter: ["==", ["get", "class"], "island"],
        layout: {
          visibility: nonBarangayVisibility,
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 6.2, 10, 10, 12, 13, 13],
          "text-letter-spacing": 0.08,
          "text-max-width": 9,
          "text-padding": 16,
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.landmark,
          "text-halo-color": "rgba(14, 14, 12, 0.92)",
          "text-halo-width": 1.6,
          "text-halo-blur": 0.3,
        },
      },
      // Clickable Philippine Provinces & Metro Manila (curated 83-anchor dataset)
      {
        id: LAYER_IDS.placeLabelsProvince,
        type: "symbol",
        source: SOURCE_IDS.phProvinces,
        minzoom: 6.5,
        maxzoom: 10.5,
        filter: ["<=", ["get", "rank"], ["step", ["zoom"], 1, 8, 2, 9, 3]],
        layout: {
          visibility: nonBarangayVisibility,
          "symbol-sort-key": ["get", "rank"],
          "text-field": ["upcase", ["get", "name"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 6.5, 11, 8, 12, 10.5, 13],
          "text-letter-spacing": 0.12,
          "text-max-width": 8,
          "text-padding": 18,
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.province,
          "text-halo-color": "rgba(13, 13, 11, 0.94)",
          "text-halo-width": 1.8,
          "text-halo-blur": 0.35,
        },
      },
      // Clickable Municipalities & Towns
      {
        id: LAYER_IDS.placeLabelsTown,
        type: "symbol",
        source: SOURCE_IDS.buildings,
        "source-layer": "place",
        minzoom: 9.5,
        maxzoom: 16,
        filter: ["==", ["get", "class"], "town"],
        layout: {
          visibility: nonBarangayVisibility,
          "symbol-sort-key": ["coalesce", ["get", "rank"], 10],
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8.2, 10, 11, 12, 14, 13.5],
          "text-max-width": 9,
          "text-padding": 19,
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.municipality,
          "text-halo-color": "rgba(13, 13, 11, 0.94)",
          "text-halo-width": 1.7,
          "text-halo-blur": 0.3,
        },
      },
      // Clickable Cities
      {
        id: LAYER_IDS.placeLabelsCity,
        type: "symbol",
        source: SOURCE_IDS.buildings,
        "source-layer": "place",
        minzoom: 4,
        maxzoom: 15.5,
        filter: [
          "all",
          ["==", ["get", "class"], "city"],
          ["any", [">=", ["zoom"], 9], ["<=", ["get", "rank"], ["step", ["zoom"], 5, 7, 6, 8, 8]]],
        ],
        layout: {
          visibility: nonBarangayVisibility,
          "symbol-sort-key": ["coalesce", ["get", "rank"], 5],
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 12, 9, 14, 13, 15],
          "text-max-width": 9,
          "text-padding": ["interpolate", ["linear"], ["zoom"], 5, 26, 10, 14],
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.city,
          "text-halo-color": "rgba(12, 12, 10, 0.95)",
          "text-halo-width": 1.9,
          "text-halo-blur": 0.3,
        },
      },
      // Clickable Barangays, Suburbs, Quarters & Villages (OSM — hidden when Barangays Only is active)
      {
        id: LAYER_IDS.placeLabelsBarangay,
        type: "symbol",
        source: SOURCE_IDS.buildings,
        "source-layer": "place",
        minzoom: 13,
        filter: [
          "match",
          ["get", "class"],
          ["suburb", "quarter", "neighbourhood", "village", "borough"],
          true,
          false,
        ],
        layout: {
          visibility: nonBarangayVisibility,
          "symbol-sort-key": ["coalesce", ["get", "rank"], 12],
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 11.2, 10, 13.5, 11.5, 16, 13],
          "text-max-width": 8.5,
          "text-padding": 18,
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.barangay,
          "text-halo-color": "rgba(13, 13, 11, 0.94)",
          "text-halo-width": 1.7,
          "text-halo-blur": 0.25,
        },
      },
      // Provinces Only mode: renders ALL 83 Philippine provinces simultaneously at max zoom out
      {
        id: LAYER_IDS.provincesOnlyLabels,
        type: "symbol",
        source: SOURCE_IDS.phProvinces,
        minzoom: 4,
        layout: {
          visibility: placeVis.provincesOnly,
          "symbol-sort-key": ["get", "rank"],
          "text-field": ["upcase", ["get", "name"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 7.6, 5.5, 8.8, 7.5, 11, 10.5, 13],
          "text-letter-spacing": 0.05,
          "text-max-width": 7.5,
          "text-padding": 1,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
          "text-optional": false,
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.province,
          "text-halo-color": "rgba(11, 11, 10, 0.96)",
          "text-halo-width": 1.6,
          "text-halo-blur": 0.25,
        },
      },
      // Official 2026 PSA PSGC Cities Only (all 149 Philippine cities)
      {
        id: LAYER_IDS.officialCityLabels,
        type: "symbol",
        source: SOURCE_IDS.officialCityLabels,
        minzoom: 4,
        layout: {
          visibility: placeVis.citiesOnly,
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 9, 7, 11, 10, 13, 13, 14.5],
          "text-max-width": 8.5,
          "text-padding": 4,
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.city,
          "text-halo-color": "rgba(12, 12, 10, 0.96)",
          "text-halo-width": 1.85,
          "text-halo-blur": 0.3,
        },
      },
      // Official 2026 PSA PSGC Barangays Only (excludes OSM subdivisions, puroks, and sitios)
      {
        id: LAYER_IDS.officialBarangayLabels,
        type: "symbol",
        source: SOURCE_IDS.officialBarangayLabels,
        minzoom: 10.5,
        layout: {
          visibility: officialBarangayVisibility,
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 10.5, 10, 13, 12, 16, 13.5],
          "text-max-width": 9,
          "text-padding": 8,
        },
        paint: {
          "text-color": MAP_PLACE_LABEL_COLORS.barangay,
          "text-halo-color": "rgba(13, 13, 11, 0.96)",
          "text-halo-width": 1.85,
          "text-halo-blur": 0.25,
        },
      },
      // Survey spot-elevation tags sampled at zoom >= 11
      {
        id: LAYER_IDS.spotElevationBadges,
        type: "symbol",
        source: SOURCE_IDS.spotElevations,
        minzoom: 11,
        filter: ["<=", ["get", "rank"], ["step", ["zoom"], 2, 13, 3, 15, 4]],
        layout: {
          visibility: spotVisibility,
          "symbol-sort-key": ["get", "rank"],
          "icon-image": SPOT_BADGE_IMAGE_ID,
          "icon-text-fit": "both",
          "icon-text-fit-padding": [2, 6, 2, 6],
          "icon-allow-overlap": false,
          "text-field": getSpotLabelExpression(unit),
          "text-font": ["Noto Sans Bold"],
          "text-size": 11,
          "text-letter-spacing": 0.03,
          "text-allow-overlap": false,
          "text-padding": 10,
        },
        paint: {
          "text-color": "#f4efe4",
          "text-halo-color": "rgba(15, 15, 13, 0.75)",
          "text-halo-width": 0.5,
        },
      },
      // Bold uppercase dark-ink labels centered inside pastel subdivision/district polygons
      // Placed last so district/subdivision names take collision priority over spot badges & context labels
      {
        id: LAYER_IDS.subdivisionOverlayLabels,
        type: "symbol",
        source: SOURCE_IDS.subdivisionOverlayLabels,
        layout: {
          visibility: subdivisionOverlayVisibility,
          "text-field": ["upcase", ["get", "label"]],
          "text-font": ["Noto Sans Bold"],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            6,
            ["case", ["get", "isDistrict"], 10.5, 8],
            9,
            ["case", ["get", "isDistrict"], 12.5, 9.5],
            12,
            ["case", ["get", "isDistrict"], 14, 11],
            15,
            ["case", ["get", "isDistrict"], 15, 12.5],
          ],
          "text-letter-spacing": 0.04,
          "text-max-width": 7,
          "text-padding": 1,
        },
        paint: {
          "text-color": "#141413",
          "text-halo-color": "rgba(255, 255, 255, 0.78)",
          "text-halo-width": 1.4,
          "text-halo-blur": 0.25,
        },
      },
    ],
  };
}

export { PH_CONTOUR_THRESHOLDS };

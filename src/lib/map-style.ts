import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";
import {
  DARK_TOPO_BASE_TILES,
  DARK_TOPO_REFERENCE_TILES,
  ESRI_WORLD_IMAGERY_TILES,
  METERS_TO_FEET,
  OPENFREEMAP_TILEJSON_URL,
  PH_CONTOUR_THRESHOLDS,
  type BasemapId,
  type ElevationUnit,
} from "./ph-presets";
import { SMOOTH_TERRARIUM_URL } from "./smooth-terrarium";
import { EMPTY_SPOT_COLLECTION } from "./spot-elevation";

export const LAYER_IDS = {
  darkTopo: "basemap-dark-topo",
  esriSatellite: "basemap-esri-satellite",
  referenceLabels: "basemap-reference-labels",
  hillshade: "terrain-hillshade",
  contoursMinor: "contours-minor",
  contoursMajor: "contours-major",
  buildings3d: "buildings-3d",
  contourLabels: "contour-labels",
  spotElevationBadges: "spot-elevation-badges",
} as const;

export const SOURCE_IDS = {
  darkTopo: "dark-topo",
  esriSatellite: "esri-satellite",
  referenceLabels: "reference-labels",
  terrainDem: "terrain-dem",
  hillshadeDem: "hillshade-dem",
  contours: "contours",
  buildings: "openfreemap-buildings",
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
}: BuildStyleParams): StyleSpecification {
  const isSatellite = basemap === "satellite";
  const contourVisibility = showContours ? "visible" : "none";
  const spotVisibility = showSpotBadges ? "visible" : "none";
  const buildingsVisibility = showBuildings ? "visible" : "none";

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
      "sky-color": "#0d0e0d",
      "sky-horizon-blend": 0.42,
      "horizon-color": "#1c1b18",
      "horizon-fog-blend": 0.62,
      "fog-color": "#151513",
      "fog-ground-blend": 0.68,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 5, 0.72, 12, 0.38],
    },
    sources: {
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
      },
      [SOURCE_IDS.hillshadeDem]: {
        type: "raster-dem",
        tiles: [SMOOTH_TERRARIUM_URL],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 12,
      },
      [SOURCE_IDS.contours]: {
        type: "vector",
        tiles: [contourTileUrl],
        minzoom: 9,
        maxzoom: 15,
      },
      [SOURCE_IDS.buildings]: {
        type: "vector",
        url: OPENFREEMAP_TILEJSON_URL,
      },
      [SOURCE_IDS.spotElevations]: {
        type: "geojson",
        data: EMPTY_SPOT_COLLECTION,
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
        id: "background-ocean",
        type: "background",
        paint: {
          "background-color": "#101110",
        },
      },
      {
        id: LAYER_IDS.darkTopo,
        type: "raster",
        source: SOURCE_IDS.darkTopo,
        layout: {
          visibility: isSatellite ? "none" : "visible",
        },
        paint: {
          "raster-brightness-min": 0.03,
          "raster-brightness-max": 0.86,
          "raster-contrast": 0.14,
          "raster-saturation": -0.35,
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
          "hillshade-shadow-color": "#090908",
          "hillshade-highlight-color": isSatellite ? "#f5ebd6" : "#dfd4be",
          "hillshade-accent-color": "#1a1916",
        },
      },
      {
        id: LAYER_IDS.referenceLabels,
        type: "raster",
        source: SOURCE_IDS.referenceLabels,
        layout: {
          visibility: "visible",
        },
        paint: {
          "raster-opacity": isSatellite ? 0.58 : 0.72,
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
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 13, 0.8, 15, 1.0],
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
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.0, 13, 1.45, 15, 1.75],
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
      // Major contour elevation labels
      {
        id: LAYER_IDS.contourLabels,
        type: "symbol",
        source: SOURCE_IDS.contours,
        "source-layer": "contours",
        minzoom: 9.5,
        filter: ["all", [">", ["get", "level"], 0], [">", ["get", "ele"], 0]],
        layout: {
          visibility: contourVisibility,
          "symbol-placement": "line",
          "symbol-spacing": 290,
          "text-field": getContourLabelExpression(unit),
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 9.5, 9.5, 13, 11, 15, 12],
          "text-max-angle": 25,
          "text-padding": 6,
        },
        paint: {
          "text-color": isSatellite ? "#f7e6bd" : "#ead7b8",
          "text-halo-color": "rgba(15, 15, 13, 0.94)",
          "text-halo-width": 1.6,
          "text-halo-blur": 0.3,
        },
      },
      // Survey spot-elevation tags sampled at zoom >= 11
      {
        id: LAYER_IDS.spotElevationBadges,
        type: "symbol",
        source: SOURCE_IDS.spotElevations,
        minzoom: 11,
        layout: {
          visibility: spotVisibility,
          "icon-image": SPOT_BADGE_IMAGE_ID,
          "icon-text-fit": "both",
          "icon-text-fit-padding": [3, 8, 3, 8],
          "icon-allow-overlap": false,
          "text-field": getSpotLabelExpression(unit),
          "text-font": ["Noto Sans Bold"],
          "text-size": 11.5,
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
    ],
  };
}

export { PH_CONTOUR_THRESHOLDS };

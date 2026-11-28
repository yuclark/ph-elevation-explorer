import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";
import {
  DARK_TOPO_BASE_TILES,
  DARK_TOPO_REFERENCE_TILES,
  ESRI_WORLD_IMAGERY_TILES,
  METERS_TO_FEET,
  PH_CONTOUR_THRESHOLDS,
  TERRARIUM_DEM_URL,
  type BasemapId,
  type ElevationUnit,
} from "./ph-presets";
import { EMPTY_SPOT_COLLECTION } from "./spot-elevation";

export const LAYER_IDS = {
  darkTopo: "basemap-dark-topo",
  esriSatellite: "basemap-esri-satellite",
  referenceLabels: "basemap-reference-labels",
  hillshade: "terrain-hillshade",
  contoursMinor: "contours-minor",
  contoursMajor: "contours-major",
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
  spotElevations: "spot-elevations",
} as const;

export const SPOT_BADGE_IMAGE_ID = "spot-elevation-pill";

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
 * Create a crisp, high-contrast dark pill image with emerald accent border
 * for MapLibre symbol layers (`icon-text-fit: "both"`).
 */
export function createSpotBadgeImage(): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const width = 96;
  const height = 40;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    return { width, height, data: new Uint8Array(width * height * 4) };
  }

  const r = 10;
  const pad = 2;

  ctx.clearRect(0, 0, width, height);

  // Dark obsidian translucent fill
  ctx.beginPath();
  ctx.roundRect(pad, pad, width - pad * 2, height - pad * 2, r);
  ctx.fillStyle = "rgba(9, 13, 22, 0.88)";
  ctx.fill();

  // Crisp cyan-amber high-contrast border
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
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
}

export function buildPhilippinesMapStyle({
  contourTileUrl,
  basemap,
  unit,
  exaggeration,
  showTerrain,
  showContours,
  showSpotBadges,
}: BuildStyleParams): StyleSpecification {
  const isSatellite = basemap === "satellite";
  const contourVisibility = showContours ? "visible" : "none";
  const spotVisibility = showSpotBadges ? "visible" : "none";

  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sky: {
      "sky-color": "#060c18",
      "sky-horizon-blend": 0.45,
      "horizon-color": "#112238",
      "horizon-fog-blend": 0.65,
      "fog-color": "#091322",
      "fog-ground-blend": 0.7,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 5, 0.8, 12, 0.45],
    },
    sources: {
      [SOURCE_IDS.darkTopo]: {
        type: "raster",
        tiles: DARK_TOPO_BASE_TILES,
        tileSize: 256,
        attribution: "Tiles © Esri — Dark Gray Canvas",
        maxzoom: 16,
      },
      [SOURCE_IDS.esriSatellite]: {
        type: "raster",
        tiles: ESRI_WORLD_IMAGERY_TILES,
        tileSize: 256,
        attribution: "Tiles © Esri — World Imagery",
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
        tiles: [TERRARIUM_DEM_URL],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 13,
      },
      [SOURCE_IDS.hillshadeDem]: {
        type: "raster-dem",
        tiles: [TERRARIUM_DEM_URL],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 13,
      },
      [SOURCE_IDS.contours]: {
        type: "vector",
        tiles: [contourTileUrl],
        minzoom: 9,
        maxzoom: 15,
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
          "background-color": "#050a14",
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
          "raster-brightness-min": 0.02,
          "raster-brightness-max": 0.88,
          "raster-contrast": 0.16,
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
          "raster-saturation": -0.05,
          "raster-contrast": 0.08,
        },
      },
      {
        id: LAYER_IDS.hillshade,
        type: "hillshade",
        source: SOURCE_IDS.hillshadeDem,
        paint: {
          "hillshade-exaggeration": isSatellite ? 0.35 : 0.72,
          "hillshade-illumination-direction": 315,
          "hillshade-shadow-color": "#020617",
          "hillshade-highlight-color": isSatellite ? "#fef3c7" : "#38bdf8",
          "hillshade-accent-color": "#0f172a",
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
          "raster-opacity": isSatellite ? 0.65 : 0.75,
        },
      },
      // Minor contour lines (level === 0, excluding 0m sea level)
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
            ? "rgba(254, 243, 199, 0.42)"
            : "rgba(56, 189, 248, 0.30)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.55, 13, 0.85, 15, 1.05],
        },
      },
      // Major contour lines (level > 0, excluding 0m sea level)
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
            ? "rgba(251, 191, 36, 0.86)"
            : "rgba(56, 189, 248, 0.78)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.05, 13, 1.55, 15, 1.85],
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
          "symbol-spacing": 280,
          "text-field": getContourLabelExpression(unit),
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 9.5, 10, 13, 11.5, 15, 12.5],
          "text-max-angle": 25,
          "text-padding": 6,
        },
        paint: {
          "text-color": isSatellite ? "#fef08a" : "#bae6fd",
          "text-halo-color": "rgba(5, 10, 20, 0.92)",
          "text-halo-width": 1.6,
          "text-halo-blur": 0.4,
        },
      },
      // Crisp high-contrast spot-elevation badges sampled at zoom >= 11
      {
        id: LAYER_IDS.spotElevationBadges,
        type: "symbol",
        source: SOURCE_IDS.spotElevations,
        minzoom: 11,
        layout: {
          visibility: spotVisibility,
          "icon-image": SPOT_BADGE_IMAGE_ID,
          "icon-text-fit": "both",
          "icon-text-fit-padding": [4, 9, 4, 9],
          "icon-allow-overlap": false,
          "text-field": getSpotLabelExpression(unit),
          "text-font": ["Noto Sans Bold"],
          "text-size": 12,
          "text-letter-spacing": 0.03,
          "text-allow-overlap": false,
          "text-padding": 10,
        },
        paint: {
          "text-color": "#f8fafc",
          "text-halo-color": "rgba(2, 6, 23, 0.7)",
          "text-halo-width": 0.6,
        },
      },
    ],
  };
}

export { PH_CONTOUR_THRESHOLDS };

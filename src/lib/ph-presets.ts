export type ElevationUnit = "m" | "ft";
export type TemperatureUnit = "c" | "f";
export type BasemapId = "dark-topo" | "satellite";
export type PlaceLabelsMode = "all" | "provinces" | "cities" | "barangays";
export type AnalysisMode = "off" | "flood" | "heat" | "walk";
export type FloodSubMode = "rise" | "susceptibility";

export interface TerrainPreset {
  id: string;
  name: string;
  shortName: string;
  region: string;
  elevationMeters: number;
  tagline: string;
  center: [number, number]; // [lng, lat]
  zoom: number;
  pitch: number;
  bearing: number;
}

export const PH_INITIAL_VIEW = {
  center: [122.5, 12.8] as [number, number],
  zoom: 5.5,
  pitch: 45,
  bearing: 0,
};

/** Strict geographic bounds of the Philippine archipelago (for GPS & URL validation). */
export const PH_MAX_BOUNDS: [[number, number], [number, number]] = [
  [115.5, 4.2],
  [127.5, 21.5],
];

/**
 * MapLibre camera panning bounds with horizontal sea margin so widescreen desktop
 * viewports (16:9 / 16:10) can zoom out to show the entire archipelago from
 * Batanes (20.9°N) to Tawi-Tawi (4.6°N) simultaneously.
 */
export const PH_CAMERA_MAX_BOUNDS: [[number, number], [number, number]] = [
  [104.0, 2.5],
  [139.0, 23.0],
];

export const PH_MIN_ZOOM = 4.5;
export const PH_MAX_ZOOM = 17.5;

/** Full archipelago bounding box covering Batanes (north) to Tawi-Tawi (south). */
export const PH_ALL_PROVINCES_BOUNDS: [[number, number], [number, number]] = [
  [116.8, 4.55],
  [126.7, 20.95],
];

export const OPENFREEMAP_TILEJSON_URL = "https://tiles.openfreemap.org/planet";

export const TERRARIUM_DEM_URL =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export const DARK_TOPO_BASE_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
];

export const DARK_TOPO_REFERENCE_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
];

export const ESRI_WORLD_IMAGERY_TILES = [
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
];

/**
 * Contour intervals tuned for Philippine topography (0m sea level to 2,954m Mt. Apo):
 * - zoom 9–10: 250m minor / 500m major
 * - zoom 11: 100m minor / 500m major
 * - zoom 12: 50m minor / 250m major
 * - zoom 13: 20m minor / 100m major
 * - zoom 14+: 10m minor / 50m major
 */
export const PH_CONTOUR_THRESHOLDS: Record<number, [number, number]> = {
  9: [250, 500],
  11: [100, 500],
  12: [50, 250],
  13: [20, 100],
  14: [10, 50],
};

export const METERS_TO_FEET = 3.280839895;

export function formatElevation(meters: number, unit: ElevationUnit): string {
  const value = unit === "ft" ? Math.round(meters * METERS_TO_FEET) : Math.round(meters);
  return `${value.toLocaleString("en-US")}${unit}`;
}

export function getActiveContourInterval(zoom: number, unit: ElevationUnit): string | null {
  if (zoom < 9) return null;
  let pair: [number, number];
  if (zoom < 11) pair = [250, 500];
  else if (zoom < 12) pair = [100, 500];
  else if (zoom < 13) pair = [50, 250];
  else if (zoom < 14) pair = [20, 100];
  else pair = [10, 50];

  if (unit === "ft") {
    const minorFt = Math.round(pair[0] * METERS_TO_FEET);
    const majorFt = Math.round(pair[1] * METERS_TO_FEET);
    return `${minorFt.toLocaleString()}ft / ${majorFt.toLocaleString()}ft`;
  }
  return `${pair[0]}m / ${pair[1]}m`;
}

export const PH_TERRAIN_PRESETS: TerrainPreset[] = [
  {
    id: "mt-apo",
    name: "Mt. Apo",
    shortName: "Mt. Apo",
    region: "Davao del Sur / Cotabato",
    elevationMeters: 2954,
    tagline: "Highest peak in the Philippines",
    center: [125.2708, 6.9875],
    zoom: 12.4,
    pitch: 64,
    bearing: -32,
  },
  {
    id: "mt-pulag",
    name: "Mt. Pulag",
    shortName: "Mt. Pulag",
    region: "Benguet / Cordillera",
    elevationMeters: 2928,
    tagline: "Sea of clouds above Luzon's highest ridge",
    center: [120.8989, 16.5976],
    zoom: 12.6,
    pitch: 66,
    bearing: 28,
  },
  {
    id: "mayon-volcano",
    name: "Mayon Volcano",
    shortName: "Mayon",
    region: "Albay, Bicol",
    elevationMeters: 2462,
    tagline: "World-famous symmetrical stratovolcano",
    center: [123.6856, 13.2572],
    zoom: 12.5,
    pitch: 65,
    bearing: -52,
  },
  {
    id: "taal-caldera",
    name: "Taal Caldera & Tagaytay Ridge",
    shortName: "Taal & Tagaytay",
    region: "Batangas / Cavite",
    elevationMeters: 650,
    tagline: "Volcanic lake caldera rimmed by Tagaytay escarpment",
    center: [120.993, 14.0113],
    zoom: 12.1,
    pitch: 60,
    bearing: 15,
  },
  {
    id: "osmena-peak",
    name: "Osmeña Peak & Cebu Highlands",
    shortName: "Osmeña Peak",
    region: "Dalaguete, Cebu",
    elevationMeters: 1013,
    tagline: "Jagged karst spires of southern Cebu",
    center: [123.4578, 9.8219],
    zoom: 13.0,
    pitch: 64,
    bearing: 42,
  },
  {
    id: "mt-kanlaon",
    name: "Mt. Kanlaon",
    shortName: "Mt. Kanlaon",
    region: "Negros Occidental / Oriental",
    elevationMeters: 2465,
    tagline: "Highest active volcano in the Visayas",
    center: [123.1325, 10.4125],
    zoom: 12.4,
    pitch: 63,
    bearing: -24,
  },
  {
    id: "sierra-madre",
    name: "Sierra Madre Range",
    shortName: "Sierra Madre",
    region: "Eastern Luzon",
    elevationMeters: 1915,
    tagline: "540 km typhoon-shield mountain spine of Luzon",
    center: [121.635, 16.365],
    zoom: 10.6,
    pitch: 62,
    bearing: -68,
  },
  {
    id: "marikina-basin",
    name: "Marikina Basin & Metro Manila",
    shortName: "Marikina Basin",
    region: "Metro Manila / Rizal",
    elevationMeters: 18,
    tagline: "Low-lying alluvial flood valley bordering Sierra Madre foothills",
    center: [121.102, 14.651],
    zoom: 12.6,
    pitch: 56,
    bearing: -22,
  },
  {
    id: "metro-cebu",
    name: "Metro Cebu · Colon–Guadalupe",
    shortName: "Metro Cebu",
    region: "Cebu, Central Visayas",
    elevationMeters: 24,
    tagline: "Dense coastal urban core rising sharply into Cebu uplands",
    center: [123.893, 10.309],
    zoom: 13.8,
    pitch: 56,
    bearing: 18,
  },
  {
    id: "baguio-city",
    name: "Baguio City",
    shortName: "Baguio City",
    region: "Benguet / Cordillera",
    elevationMeters: 1470,
    tagline: "Cool highland pine city on steep Cordillera slopes",
    center: [120.596, 16.4023],
    zoom: 13.6,
    pitch: 58,
    bearing: -15,
  },
];

import type { MultiPolygon, Polygon } from "geojson";
import { PH_MAX_BOUNDS } from "./ph-presets";
import { fetchNominatimJson } from "./nominatim-client";

export interface NominatimResult {
  placeId: number;
  osmType?: "node" | "way" | "relation";
  osmId?: number;
  displayName: string;
  primaryName: string;
  secondaryName: string;
  lat: number;
  lon: number;
  category: string;
  type: string;
  addressType?: string;
  address?: Record<string, string>;
  boundingBox?: [number, number, number, number]; // [south, north, west, east]
  geojson?: Polygon | MultiPolygon;
}

interface RawNominatimItem {
  place_id: number;
  osm_type?: "node" | "way" | "relation";
  osm_id?: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  class?: string;
  category?: string;
  type?: string;
  addresstype?: string;
  address?: Record<string, string>;
  boundingbox?: [string, string, string, string];
  geojson?: {
    type: string;
    coordinates?: unknown;
  };
}

const NON_ZONE_TYPES = new Set([
  "peak",
  "volcano",
  "ridge",
  "saddle",
  "cliff",
  "spring",
  "cave_entrance",
  "waterfall",
  "beach",
  "stone",
  "rock",
  "tree",
  "mall",
  "supermarket",
  "restaurant",
  "hotel",
  "hospital",
  "school",
  "university",
  "aerodrome",
  "airport",
  "station",
  "bridge",
  "tower",
  "monument",
]);

const NON_ZONE_CATEGORIES = new Set([
  "amenity",
  "shop",
  "tourism",
  "building",
  "highway",
  "railway",
  "aeroway",
  "office",
  "craft",
  "healthcare",
  "man_made",
  "historic",
  "emergency",
  "military",
]);

const ZONE_TYPES = new Set([
  "administrative",
  "political",
  "region",
  "state",
  "province",
  "county",
  "state_district",
  "district",
  "city",
  "municipality",
  "town",
  "borough",
  "city_district",
  "suburb",
  "quarter",
  "neighbourhood",
  "village",
  "hamlet",
  "isolated_dwelling",
  "island",
  "archipelago",
  "islet",
  "peninsula",
  "national_park",
  "protected_area",
  "nature_reserve",
  "bay",
  "lake",
  "lagoon",
  "water",
]);

/**
 * Determine whether a Nominatim search result represents a geographical region
 * or administrative zone (province, region, city, municipality, barangay, island, etc.)
 * rather than a point landmark, peak, street, or POI.
 */
export function isGeographicZoneResult(result: NominatimResult): boolean {
  const cat = result.category.toLowerCase();
  const type = result.type.toLowerCase();
  const addrType = (result.addressType ?? "").toLowerCase();

  if (NON_ZONE_TYPES.has(type) || NON_ZONE_TYPES.has(addrType)) {
    return false;
  }
  if (NON_ZONE_CATEGORIES.has(cat)) {
    return false;
  }

  if (cat === "boundary") {
    return true;
  }
  if (ZONE_TYPES.has(addrType) || ZONE_TYPES.has(type)) {
    return true;
  }
  if (cat === "place" && Boolean(result.geojson)) {
    return true;
  }
  return false;
}

export async function searchPhilippinesLocations(
  query: string,
  signal?: AbortSignal
): Promise<NominatimResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const params = new URLSearchParams({
    q: trimmed,
    format: "jsonv2",
    countrycodes: "ph",
    addressdetails: "1",
    polygon_geojson: "1",
    polygon_threshold: "0.001",
    limit: "6",
    viewbox: `${PH_MAX_BOUNDS[0][0]},${PH_MAX_BOUNDS[1][1]},${PH_MAX_BOUNDS[1][0]},${PH_MAX_BOUNDS[0][1]}`,
    bounded: "1",
  });

  const raw = await fetchNominatimJson<RawNominatimItem[]>("search", params, signal);
  if (!Array.isArray(raw)) return [];

  const filtered = raw
    .map((item) => {
      const parts = item.display_name.split(",").map((s) => s.trim());
      const primaryName = item.name?.trim() || parts[0] || item.display_name;
      const secondaryParts = parts.slice(1).filter((p) => p.toLowerCase() !== "philippines");
      const secondaryName = secondaryParts.slice(0, 3).join(", ") || "Philippines";

      const lat = Number.parseFloat(item.lat);
      const lon = Number.parseFloat(item.lon);

      const boundingBox =
        item.boundingbox && item.boundingbox.length === 4
          ? ([
              Number.parseFloat(item.boundingbox[0]),
              Number.parseFloat(item.boundingbox[1]),
              Number.parseFloat(item.boundingbox[2]),
              Number.parseFloat(item.boundingbox[3]),
            ] as [number, number, number, number])
          : undefined;

      const geojson =
        item.geojson &&
        (item.geojson.type === "Polygon" || item.geojson.type === "MultiPolygon") &&
        Array.isArray(item.geojson.coordinates) &&
        item.geojson.coordinates.length > 0
          ? (item.geojson as Polygon | MultiPolygon)
          : undefined;

      return {
        placeId: item.place_id,
        osmType: item.osm_type,
        osmId: item.osm_id,
        displayName: item.display_name,
        primaryName,
        secondaryName,
        lat,
        lon,
        category: item.category ?? item.class ?? "place",
        type: item.type ?? "locality",
        addressType: item.addresstype,
        address: item.address,
        boundingBox,
        geojson,
      };
    })
    .filter(
      (r) =>
        Number.isFinite(r.lat) &&
        Number.isFinite(r.lon) &&
        r.lon >= PH_MAX_BOUNDS[0][0] &&
        r.lon <= PH_MAX_BOUNDS[1][0] &&
        r.lat >= PH_MAX_BOUNDS[0][1] &&
        r.lat <= PH_MAX_BOUNDS[1][1]
    );

  // Deduplicate identical OSM objects or duplicate label+context entries
  const seenKeys = new Set<string>();
  const deduped: NominatimResult[] = [];
  for (const item of filtered) {
    const osmKey =
      item.osmType && item.osmId ? `${item.osmType}:${item.osmId}` : null;
    const textKey = `${item.primaryName.toLowerCase()}|${item.secondaryName.toLowerCase()}|${(
      item.addressType ?? item.type
    ).toLowerCase()}`;
    if ((osmKey && seenKeys.has(osmKey)) || seenKeys.has(textKey)) {
      continue;
    }
    if (osmKey) seenKeys.add(osmKey);
    seenKeys.add(textKey);
    deduped.push(item);
  }
  return deduped;
}

/**
 * Pick an engaging 3D flyTo camera based on the searched OSM feature type.
 */
export function getCameraForSearchResult(result: NominatimResult): {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
} {
  const t = result.type.toLowerCase();
  const c = result.category.toLowerCase();

  if (t === "peak" || t === "volcano" || t === "ridge" || t === "saddle" || c === "natural") {
    return {
      center: [result.lon, result.lat],
      zoom: 13.0,
      pitch: 64,
      bearing: -25,
    };
  }

  if (t === "island" || t === "archipelago") {
    return {
      center: [result.lon, result.lat],
      zoom: 10.8,
      pitch: 55,
      bearing: -15,
    };
  }

  if (t === "village" || t === "suburb" || t === "neighbourhood" || t === "hamlet" || t === "quarter") {
    return {
      center: [result.lon, result.lat],
      zoom: 13.5,
      pitch: 58,
      bearing: 18,
    };
  }

  if (t === "city" || t === "town" || t === "municipality") {
    return {
      center: [result.lon, result.lat],
      zoom: 12.2,
      pitch: 56,
      bearing: -18,
    };
  }

  return {
    center: [result.lon, result.lat],
    zoom: 12.4,
    pitch: 58,
    bearing: -20,
  };
}

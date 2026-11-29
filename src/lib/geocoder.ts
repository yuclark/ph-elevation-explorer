import { PH_MAX_BOUNDS } from "./ph-presets";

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
  boundingBox?: [number, number, number, number]; // [south, north, west, east]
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
  boundingbox?: [string, string, string, string];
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
    limit: "6",
    viewbox: `${PH_MAX_BOUNDS[0][0]},${PH_MAX_BOUNDS[1][1]},${PH_MAX_BOUNDS[1][0]},${PH_MAX_BOUNDS[0][1]}`,
    bounded: "1",
  });

  const response = await fetch(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
    {
      signal,
      headers: {
        Accept: "application/json",
      },
    }
  );

  if (!response.ok) {
    throw new Error(`Nominatim search failed (${response.status})`);
  }

  const raw: RawNominatimItem[] = await response.json();

  return raw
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
        boundingBox,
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

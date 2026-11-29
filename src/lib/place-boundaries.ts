import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import { PH_MAX_BOUNDS } from "./ph-presets";
import { isGeographicZoneResult, type NominatimResult } from "./geocoder";
import { fetchNominatimJson } from "./nominatim-client";

export type PlaceTier =
  | "region"
  | "province"
  | "city"
  | "municipality"
  | "barangay"
  | "island"
  | "place";

export interface ClickedPlaceTarget {
  name: string;
  tier: PlaceTier;
  osmClass: string;
  lng: number;
  lat: number;
  parentHint?: string;
  searchQuery?: string;
  osmType?: "node" | "way" | "relation";
  osmId?: number;
}

export interface ParentRegionChip {
  name: string;
  tier: PlaceTier;
  lng: number;
  lat: number;
}

export interface ResolvedPlaceBoundary {
  id: string;
  name: string;
  displayName: string;
  subtitle: string;
  tier: PlaceTier;
  center: [number, number];
  bounds: [[number, number], [number, number]]; // [[west, south], [east, north]]
  geometry: Polygon | MultiPolygon;
  isApproximate: boolean;
  osmType?: string;
  osmId?: number;
  parents: ParentRegionChip[];
}

export type SelectedBoundaryCollection = FeatureCollection<
  Polygon | MultiPolygon,
  {
    name: string;
    tier: PlaceTier;
    approximate: boolean;
  }
>;

export const EMPTY_BOUNDARY_COLLECTION: SelectedBoundaryCollection = {
  type: "FeatureCollection",
  features: [],
};

interface NominatimAddress {
  neighbourhood?: string;
  quarter?: string;
  suburb?: string;
  village?: string;
  hamlet?: string;
  city_district?: string;
  town?: string;
  municipality?: string;
  city?: string;
  county?: string;
  state_district?: string;
  province?: string;
  state?: string;
  region?: string;
  island?: string;
  country?: string;
}

export interface RawBoundaryCandidate {
  place_id: number;
  osm_type?: "node" | "way" | "relation";
  osm_id?: number;
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
  category?: string;
  class?: string;
  type?: string;
  addresstype?: string;
  boundingbox?: [string, string, string, string];
  address?: NominatimAddress;
  geojson?: {
    type: string;
    coordinates?: unknown;
  };
}

const MAX_BOUNDARY_CACHE_ENTRIES = 80;
const boundaryCache = new Map<string, ResolvedPlaceBoundary>();

function getCachedBoundary(key: string): ResolvedPlaceBoundary | undefined {
  const existing = boundaryCache.get(key);
  if (!existing) return undefined;
  // Refresh recency for LRU eviction
  boundaryCache.delete(key);
  boundaryCache.set(key, existing);
  return existing;
}

function setCachedBoundary(key: string, value: ResolvedPlaceBoundary): void {
  if (boundaryCache.has(key)) {
    boundaryCache.delete(key);
  } else if (boundaryCache.size >= MAX_BOUNDARY_CACHE_ENTRIES) {
    const oldestKey = boundaryCache.keys().next().value;
    if (oldestKey !== undefined) {
      boundaryCache.delete(oldestKey);
    }
  }
  boundaryCache.set(key, value);
}

export function buildBoundaryFeatureCollection(
  boundary: ResolvedPlaceBoundary | null
): SelectedBoundaryCollection {
  if (!boundary) return EMPTY_BOUNDARY_COLLECTION;
  const feature: Feature<
    Polygon | MultiPolygon,
    { name: string; tier: PlaceTier; approximate: boolean }
  > = {
    type: "Feature",
    geometry: boundary.geometry,
    properties: {
      name: boundary.name,
      tier: boundary.tier,
      approximate: boundary.isApproximate,
    },
  };
  return {
    type: "FeatureCollection",
    features: [feature],
  };
}

export function formatPlaceTierLabel(tier: PlaceTier): string {
  switch (tier) {
    case "region":
      return "Region";
    case "province":
      return "Province";
    case "city":
      return "City";
    case "municipality":
      return "Municipality";
    case "barangay":
      return "Barangay";
    case "island":
      return "Island";
    default:
      return "Place";
  }
}

export function mapOsmClassToTier(osmClass: string): PlaceTier {
  const c = osmClass.toLowerCase();
  if (c === "region") return "region";
  if (c === "province" || c === "state") return "province";
  if (c === "city") return "city";
  if (c === "town" || c === "municipality") return "municipality";
  if (c === "island" || c === "archipelago") return "island";
  if (
    c === "suburb" ||
    c === "quarter" ||
    c === "neighbourhood" ||
    c === "village" ||
    c === "hamlet" ||
    c === "isolated_dwelling" ||
    c === "borough" ||
    c === "city_district"
  ) {
    return "barangay";
  }
  return "place";
}

function normalizeName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(barangay|brgy\.?|bgy\.?)\s+/g, "")
    .replace(/\b(province of|city of|municipality of)\s+/g, "")
    .replace(/\s+(province|city|municipality)\b/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isPolygonalGeoJSON(
  geojson?: { type: string; coordinates?: unknown }
): geojson is Polygon | MultiPolygon {
  return (
    !!geojson &&
    (geojson.type === "Polygon" || geojson.type === "MultiPolygon") &&
    Array.isArray(geojson.coordinates) &&
    geojson.coordinates.length > 0
  );
}

function parseBbox(
  bbox?: [string, string, string, string]
): [number, number, number, number] | null {
  if (!bbox || bbox.length !== 4) return null;
  const south = Number.parseFloat(bbox[0]);
  const north = Number.parseFloat(bbox[1]);
  const west = Number.parseFloat(bbox[2]);
  const east = Number.parseFloat(bbox[3]);
  if (
    !Number.isFinite(south) ||
    !Number.isFinite(north) ||
    !Number.isFinite(west) ||
    !Number.isFinite(east)
  ) {
    return null;
  }
  return [south, north, west, east];
}

function computePolygonBounds(
  geometry: Polygon | MultiPolygon,
  fallbackLng = 122.5,
  fallbackLat = 12.8
): [[number, number], [number, number]] {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const visitRing = (ring: Position[]) => {
    for (const coord of ring) {
      const lng = coord[0];
      const lat = coord[1];
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  };

  if (geometry.type === "Polygon") {
    for (const ring of geometry.coordinates) visitRing(ring);
  } else {
    for (const poly of geometry.coordinates) {
      for (const ring of poly) visitRing(ring);
    }
  }

  if (
    !Number.isFinite(minLng) ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLng) ||
    !Number.isFinite(maxLat)
  ) {
    return [
      [fallbackLng - 0.01, fallbackLat - 0.01],
      [fallbackLng + 0.01, fallbackLat + 0.01],
    ];
  }

  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

function createApproximateCirclePolygon(
  lng: number,
  lat: number,
  radiusDeg: number
): Polygon {
  const steps = 48;
  const latRad = (lat * Math.PI) / 180;
  const cosLat = Math.max(0.2, Math.cos(latRad));
  const ring: Position[] = [];

  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const dLng = (Math.cos(angle) * radiusDeg) / cosLat;
    const dLat = Math.sin(angle) * radiusDeg;
    ring.push([lng + dLng, lat + dLat]);
  }

  return {
    type: "Polygon",
    coordinates: [ring],
  };
}

function getPolygonThreshold(tier: PlaceTier): string {
  switch (tier) {
    case "region":
      return "0.0018";
    case "province":
      return "0.0012";
    case "island":
      return "0.0008";
    case "city":
    case "municipality":
      return "0.0003";
    case "barangay":
      return "0.0001";
    default:
      return "0.0003";
  }
}

function buildViewbox(lng: number, lat: number, deltaDeg: number): string {
  const west = Math.max(PH_MAX_BOUNDS[0][0], lng - deltaDeg);
  const east = Math.min(PH_MAX_BOUNDS[1][0], lng + deltaDeg);
  const south = Math.max(PH_MAX_BOUNDS[0][1], lat - deltaDeg);
  const north = Math.min(PH_MAX_BOUNDS[1][1], lat + deltaDeg);
  return `${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)},${south.toFixed(5)}`;
}

async function fetchNominatimSearch(
  paramsObj: Record<string, string>,
  signal?: AbortSignal
): Promise<RawBoundaryCandidate[]> {
  const params = new URLSearchParams({
    format: "jsonv2",
    countrycodes: "ph",
    addressdetails: "1",
    polygon_geojson: "1",
    ...paramsObj,
  });

  const data = await fetchNominatimJson<RawBoundaryCandidate[]>("search", params, signal);
  return Array.isArray(data) ? data : [];
}

async function fetchNominatimReverse(
  lat: number,
  lng: number,
  zoom: number,
  polygonThreshold: string,
  signal?: AbortSignal
): Promise<RawBoundaryCandidate | null> {
  const params = new URLSearchParams({
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
    zoom: String(zoom),
    format: "jsonv2",
    addressdetails: "1",
    polygon_geojson: "1",
    polygon_threshold: polygonThreshold,
  });

  try {
    const data = await fetchNominatimJson<RawBoundaryCandidate & { error?: string }>(
      "reverse",
      params,
      signal
    );
    if (!data || data.error || !data.place_id) return null;
    return data;
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return null;
  }
}

async function fetchNominatimLookup(
  osmType: "node" | "way" | "relation",
  osmId: number,
  polygonThreshold: string,
  signal?: AbortSignal
): Promise<RawBoundaryCandidate | null> {
  const prefix = osmType === "relation" ? "R" : osmType === "way" ? "W" : "N";
  const params = new URLSearchParams({
    osm_ids: `${prefix}${osmId}`,
    format: "jsonv2",
    addressdetails: "1",
    polygon_geojson: "1",
    polygon_threshold: polygonThreshold,
  });

  try {
    const data = await fetchNominatimJson<RawBoundaryCandidate[]>("lookup", params, signal);
    return Array.isArray(data) && data.length > 0 ? data[0] : null;
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return null;
  }
}

function inferTierFromCandidate(
  candidate: RawBoundaryCandidate,
  fallbackTier: PlaceTier
): PlaceTier {
  const addrType = (candidate.addresstype ?? "").toLowerCase();
  const type = (candidate.type ?? "").toLowerCase();

  if (addrType === "region") return "region";
  if (addrType === "province" || addrType === "state") return "province";
  if (addrType === "city") return "city";
  if (addrType === "municipality" || addrType === "town") return "municipality";
  if (
    addrType === "suburb" ||
    addrType === "quarter" ||
    addrType === "neighbourhood" ||
    addrType === "village" ||
    addrType === "hamlet" ||
    addrType === "borough" ||
    addrType === "city_district"
  ) {
    return "barangay";
  }
  if (addrType === "island" || type === "island" || type === "archipelago") {
    return "island";
  }
  return fallbackTier;
}

function extractParentChips(
  address: NominatimAddress | undefined,
  selfName: string,
  selfTier: PlaceTier,
  lng: number,
  lat: number,
  parentHint?: string
): ParentRegionChip[] {
  const chips: ParentRegionChip[] = [];
  const seen = new Set<string>([normalizeName(selfName)]);

  const pushChip = (name: string | undefined, tier: PlaceTier) => {
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const norm = normalizeName(trimmed);
    if (!norm || norm === "philippines" || seen.has(norm)) return;
    seen.add(norm);
    chips.push({ name: trimmed, tier, lng, lat });
  };

  if (address) {
    if (selfTier === "barangay" || selfTier === "place") {
      pushChip(address.city, "city");
      pushChip(address.municipality ?? address.town, "municipality");
    }
    if (
      selfTier === "barangay" ||
      selfTier === "city" ||
      selfTier === "municipality" ||
      selfTier === "island" ||
      selfTier === "place"
    ) {
      pushChip(address.province ?? address.state ?? address.county, "province");
    }
    if (selfTier !== "region") {
      pushChip(address.region, "region");
    }
  }

  if (parentHint && selfTier !== "region") {
    pushChip(parentHint, selfTier === "province" ? "region" : "province");
  }

  return chips.slice(0, 3);
}

function buildSubtitle(
  candidate: RawBoundaryCandidate | null,
  parents: ParentRegionChip[],
  fallback?: string
): string {
  if (parents.length > 0) {
    return parents.map((p) => p.name).join(" · ");
  }
  if (candidate?.display_name) {
    const parts = candidate.display_name
      .split(",")
      .map((s) => s.trim())
      .slice(1)
      .filter((p) => p.toLowerCase() !== "philippines");
    if (parts.length > 0) {
      return parts.slice(0, 3).join(" · ");
    }
  }
  return fallback ?? "Philippines";
}

const EARTH_RADIUS_KM = 6371;

export function haversineDistanceKm(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number
): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) *
      Math.cos(lat2 * toRad) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

/**
 * Shortest great-circle distance (km) from a point to a [south, north, west, east] bbox.
 * Returns 0 if the point lies inside the bounding box.
 */
export function distancePointToBboxKm(
  lng: number,
  lat: number,
  bbox: [number, number, number, number]
): number {
  const [south, north, west, east] = bbox;
  const clampedLng = Math.min(east, Math.max(west, lng));
  const clampedLat = Math.min(north, Math.max(south, lat));
  if (clampedLng === lng && clampedLat === lat) return 0;
  return haversineDistanceKm(lng, lat, clampedLng, clampedLat);
}

interface TierProximityLimits {
  maxEdgeKm: number;
  maxCenterKm: number;
  maxSpanDeg: number;
}

function getTierProximityLimits(tier: PlaceTier): TierProximityLimits {
  switch (tier) {
    case "barangay":
      return { maxEdgeKm: 10, maxCenterKm: 25, maxSpanDeg: 0.45 };
    case "city":
    case "municipality":
      return { maxEdgeKm: 22, maxCenterKm: 60, maxSpanDeg: 1.35 };
    case "island":
      return { maxEdgeKm: 30, maxCenterKm: 200, maxSpanDeg: 6.5 };
    case "province":
      return { maxEdgeKm: 55, maxCenterKm: 280, maxSpanDeg: 6.0 };
    case "region":
      return { maxEdgeKm: 110, maxCenterKm: 450, maxSpanDeg: 9.0 };
    default:
      return { maxEdgeKm: 20, maxCenterKm: 55, maxSpanDeg: 1.5 };
  }
}

/**
 * Hard geographic gate so a clicked label NEVER resolves to a same-name place
 * located in a different city, province, or island far away.
 */
export function isCandidateWithinProximity(
  candidate: RawBoundaryCandidate,
  target: ClickedPlaceTarget
): boolean {
  const limits = getTierProximityLimits(target.tier);
  const cLat = Number.parseFloat(candidate.lat);
  const cLng = Number.parseFloat(candidate.lon);
  const bbox = parseBbox(candidate.boundingbox);

  if (bbox) {
    const [south, north, west, east] = bbox;
    const spanDeg = Math.max(east - west, north - south);
    if (spanDeg > limits.maxSpanDeg) {
      return false;
    }

    const edgeKm = distancePointToBboxKm(target.lng, target.lat, bbox);
    if (edgeKm > limits.maxEdgeKm) {
      return false;
    }

    if (edgeKm > 0 && Number.isFinite(cLat) && Number.isFinite(cLng)) {
      const centerKm = haversineDistanceKm(target.lng, target.lat, cLng, cLat);
      if (centerKm > limits.maxCenterKm) {
        return false;
      }
    }
    return true;
  }

  if (Number.isFinite(cLat) && Number.isFinite(cLng)) {
    const centerKm = haversineDistanceKm(target.lng, target.lat, cLng, cLat);
    return centerKm <= limits.maxEdgeKm;
  }

  return false;
}

export function scoreBoundaryCandidate(
  candidate: RawBoundaryCandidate,
  target: ClickedPlaceTarget
): number {
  if (!isCandidateWithinProximity(candidate, target)) {
    return -Infinity;
  }

  let score = 0;

  const hasPoly = isPolygonalGeoJSON(candidate.geojson);
  if (hasPoly) score += 120;

  const category = (candidate.category ?? candidate.class ?? "").toLowerCase();
  const type = (candidate.type ?? "").toLowerCase();
  const addrType = (candidate.addresstype ?? "").toLowerCase();

  if (category === "boundary" || type === "administrative") score += 45;
  if (candidate.osm_type === "relation") score += 25;

  const targetNorm = normalizeName(target.name);
  const candRawName =
    candidate.name?.trim() || candidate.display_name?.split(",")[0]?.trim() || "";
  const candNorm = normalizeName(candRawName);

  if (candNorm === targetNorm) {
    score += 65;
  } else if (
    candNorm &&
    targetNorm &&
    (candNorm.includes(targetNorm) || targetNorm.includes(candNorm))
  ) {
    score += 30;
  } else {
    score -= 35;
  }

  const bbox = parseBbox(candidate.boundingbox);
  const cLat = Number.parseFloat(candidate.lat);
  const cLng = Number.parseFloat(candidate.lon);
  const limits = getTierProximityLimits(target.tier);

  if (bbox) {
    const [south, north, west, east] = bbox;
    const span = Math.max(east - west, north - south);
    const edgeKm = distancePointToBboxKm(target.lng, target.lat, bbox);

    if (edgeKm === 0) {
      score += 60;
    } else {
      score -= (edgeKm / Math.max(1, limits.maxEdgeKm)) * 90;
    }

    if (Number.isFinite(cLat) && Number.isFinite(cLng)) {
      const centerKm = haversineDistanceKm(target.lng, target.lat, cLng, cLat);
      score -= Math.min(45, (centerKm / Math.max(1, limits.maxCenterKm)) * 45);
    }

    // Tier-appropriate geographic scale checks
    if (target.tier === "barangay") {
      if (span > 0.002 && span <= 0.25) score += 25;
    } else if (target.tier === "city" || target.tier === "municipality") {
      if (span >= 0.015 && span <= 0.85) score += 25;
    } else if (target.tier === "province") {
      if (span < 0.08) score -= 60; // reject tiny street/barangay
      else if (span >= 0.2) score += 35;
    } else if (target.tier === "region") {
      if (span < 0.2) score -= 70;
      else if (span >= 0.4) score += 35;
    }
  } else if (Number.isFinite(cLat) && Number.isFinite(cLng)) {
    const centerKm = haversineDistanceKm(target.lng, target.lat, cLng, cLat);
    score -= (centerKm / Math.max(1, limits.maxEdgeKm)) * 80;
  }

  // Tier-specific addresstype match
  if (target.tier === "barangay") {
    if (
      [
        "suburb",
        "quarter",
        "neighbourhood",
        "village",
        "hamlet",
        "borough",
        "city_district",
      ].includes(addrType)
    ) {
      score += 40;
    } else if (["state", "province", "region", "country"].includes(addrType)) {
      score -= 80;
    }
  } else if (target.tier === "city" || target.tier === "municipality") {
    if (["city", "municipality", "town"].includes(addrType)) {
      score += 45;
    } else if (["state", "province", "region"].includes(addrType)) {
      score -= 55;
    } else if (["suburb", "neighbourhood", "quarter"].includes(addrType)) {
      score -= 30;
    }
  } else if (target.tier === "province") {
    if (["state", "province", "county", "region"].includes(addrType)) {
      score += 55;
    } else if (["city", "town", "municipality"].includes(addrType)) {
      // Metro Manila or highly urbanized independent city fallback is okay if needed,
      // but lower than an explicit province/state boundary.
      score -= 20;
    } else if (["suburb", "village", "neighbourhood", "road"].includes(addrType)) {
      score -= 70;
    }
  } else if (target.tier === "region") {
    if (["region", "state"].includes(addrType)) {
      score += 55;
    }
  } else if (target.tier === "island") {
    if (addrType === "island" || type === "island" || type === "archipelago") {
      score += 60;
    }
  }

  return score;
}

function finalizeResolvedBoundary(
  candidate: RawBoundaryCandidate,
  target: ClickedPlaceTarget
): ResolvedPlaceBoundary {
  const tier = inferTierFromCandidate(candidate, target.tier);
  const rawName =
    candidate.name?.trim() ||
    candidate.display_name?.split(",")[0]?.trim() ||
    target.name;

  const cLat = Number.parseFloat(candidate.lat);
  const cLng = Number.parseFloat(candidate.lon);
  const centerLng = Number.isFinite(cLng) ? cLng : target.lng;
  const centerLat = Number.isFinite(cLat) ? cLat : target.lat;

  let geometry: Polygon | MultiPolygon;
  let isApproximate = false;

  if (isPolygonalGeoJSON(candidate.geojson)) {
    geometry = candidate.geojson;
  } else {
    isApproximate = true;
    const bbox = parseBbox(candidate.boundingbox);
    let radiusDeg = target.tier === "barangay" ? 0.0075 : 0.025;
    if (bbox) {
      const span = Math.max(bbox[1] - bbox[0], bbox[3] - bbox[2]);
      if (span > 0.002) {
        radiusDeg = Math.min(0.04, Math.max(0.0045, span * 0.55));
      }
    }
    geometry = createApproximateCirclePolygon(centerLng, centerLat, radiusDeg);
  }

  const bounds = computePolygonBounds(geometry, centerLng, centerLat);
  const resolvedCenter: [number, number] = [
    (bounds[0][0] + bounds[1][0]) / 2,
    (bounds[0][1] + bounds[1][1]) / 2,
  ];
  const parents = extractParentChips(
    candidate.address,
    rawName,
    tier,
    resolvedCenter[0],
    resolvedCenter[1],
    target.parentHint
  );

  return {
    id: `${candidate.osm_type ?? "place"}-${candidate.osm_id ?? candidate.place_id}`,
    name: rawName,
    displayName: candidate.display_name ?? rawName,
    subtitle: buildSubtitle(candidate, parents, target.parentHint),
    tier,
    center: resolvedCenter,
    bounds,
    geometry,
    isApproximate,
    osmType: candidate.osm_type,
    osmId: candidate.osm_id,
    parents,
  };
}

function buildFallbackBoundary(
  target: ClickedPlaceTarget,
  reverseContext?: RawBoundaryCandidate | null
): ResolvedPlaceBoundary {
  const radiusDeg =
    target.tier === "barangay"
      ? 0.0075
      : target.tier === "city" || target.tier === "municipality"
      ? 0.03
      : 0.12;
  const geometry = createApproximateCirclePolygon(target.lng, target.lat, radiusDeg);
  const bounds = computePolygonBounds(geometry, target.lng, target.lat);
  const parents = extractParentChips(
    reverseContext?.address,
    target.name,
    target.tier,
    target.lng,
    target.lat,
    target.parentHint
  );

  return {
    id: `approx-${target.tier}-${normalizeName(target.name)}-${target.lng.toFixed(3)}-${target.lat.toFixed(3)}`,
    name: target.name,
    displayName: target.name,
    subtitle: buildSubtitle(reverseContext ?? null, parents, target.parentHint),
    tier: target.tier,
    center: [target.lng, target.lat],
    bounds,
    geometry,
    isApproximate: true,
    parents,
  };
}

function getCacheKey(target: ClickedPlaceTarget): string {
  const precision = target.tier === "barangay" ? 2 : 1;
  return `${target.tier}:${normalizeName(target.name)}:${target.lng.toFixed(precision)}:${target.lat.toFixed(precision)}`;
}

/**
 * Resolve any clicked map place label (barangay, city, municipality, province,
 * region, or island) into its administrative GeoJSON polygon boundary.
 */
export async function resolvePlaceBoundary(
  target: ClickedPlaceTarget,
  signal?: AbortSignal
): Promise<ResolvedPlaceBoundary> {
  const cacheKey = getCacheKey(target);
  const cached = getCachedBoundary(cacheKey);
  if (cached) return cached;

  const threshold = getPolygonThreshold(target.tier);

  // Direct OSM lookup when restoring from a shared URL or exact OSM reference
  if (target.osmType && target.osmId && target.osmType !== "node") {
    const osmCacheKey = `osm:${target.osmType}:${target.osmId}`;
    const cachedOsm = getCachedBoundary(osmCacheKey);
    if (cachedOsm) return cachedOsm;

    const direct = await fetchNominatimLookup(
      target.osmType,
      target.osmId,
      threshold,
      signal
    );
    if (direct && isPolygonalGeoJSON(direct.geojson)) {
      const resolved = finalizeResolvedBoundary(direct, target);
      setCachedBoundary(osmCacheKey, resolved);
      setCachedBoundary(cacheKey, resolved);
      return resolved;
    }
  }

  const candidates: RawBoundaryCandidate[] = [];
  let reverseContext: RawBoundaryCandidate | null = null;

  if (target.tier === "barangay") {
    // 1. Reverse geocode at barangay zoom first — disambiguates duplicate names like "Poblacion"
    reverseContext = await fetchNominatimReverse(
      target.lat,
      target.lng,
      14,
      threshold,
      signal
    );

    if (reverseContext && isPolygonalGeoJSON(reverseContext.geojson)) {
      const revName = normalizeName(
        reverseContext.name ?? reverseContext.display_name?.split(",")[0] ?? ""
      );
      const tgtName = normalizeName(target.name);
      const revBbox = parseBbox(reverseContext.boundingbox);
      const revSpan = revBbox
        ? Math.max(revBbox[3] - revBbox[2], revBbox[1] - revBbox[0])
        : 0;

      if (
        revSpan <= 0.45 &&
        isCandidateWithinProximity(reverseContext, target) &&
        (revName === tgtName || revName.includes(tgtName) || tgtName.includes(revName))
      ) {
        const resolved = finalizeResolvedBoundary(reverseContext, target);
        setCachedBoundary(cacheKey, resolved);
        return resolved;
      }
    }

    // 2. Bounded search scoped to the parent city/municipality around clicked point
    const parentArea =
      reverseContext?.address?.city ??
      reverseContext?.address?.municipality ??
      reverseContext?.address?.town ??
      reverseContext?.address?.province ??
      reverseContext?.address?.state ??
      target.parentHint;

    const queryText = parentArea ? `${target.name}, ${parentArea}` : target.name;
    const boundedResults = await fetchNominatimSearch(
      {
        q: queryText,
        limit: "8",
        polygon_threshold: threshold,
        viewbox: buildViewbox(target.lng, target.lat, 0.14),
        bounded: "1",
      },
      signal
    );
    candidates.push(...boundedResults);

    // 3. Retry with explicit "Barangay" prefix if no polygonal boundary matched yet
    const hasPolygonHit = candidates.some((c) => isPolygonalGeoJSON(c.geojson));
    if (!hasPolygonHit && !/^brgy\.?|^barangay\b/i.test(target.name.trim())) {
      const brgyQuery = parentArea
        ? `Barangay ${target.name}, ${parentArea}`
        : `Barangay ${target.name}`;
      const brgyResults = await fetchNominatimSearch(
        {
          q: brgyQuery,
          limit: "6",
          polygon_threshold: threshold,
          viewbox: buildViewbox(target.lng, target.lat, 0.18),
          bounded: "1",
        },
        signal
      );
      candidates.push(...brgyResults);
    }
  } else if (target.tier === "province") {
    const baseQuery = target.searchQuery ?? target.name;
    const primaryQuery =
      /metro manila|mountain province|province/i.test(baseQuery)
        ? baseQuery
        : `${baseQuery} Province`;

    const provinceHits = await fetchNominatimSearch(
      {
        q: primaryQuery,
        limit: "8",
        polygon_threshold: threshold,
        viewbox: buildViewbox(target.lng, target.lat, 2.2),
      },
      signal
    );
    candidates.push(...provinceHits);

    const hasStrongProvincePoly = candidates.some(
      (c) =>
        isCandidateWithinProximity(c, target) &&
        isPolygonalGeoJSON(c.geojson) &&
        ["state", "province", "county", "region"].includes(
          (c.addresstype ?? "").toLowerCase()
        )
    );

    if (!hasStrongProvincePoly) {
      const bareHits = await fetchNominatimSearch(
        {
          q: baseQuery,
          limit: "8",
          polygon_threshold: threshold,
          viewbox: buildViewbox(target.lng, target.lat, 2.2),
        },
        signal
      );
      candidates.push(...bareHits);
    }

    if (
      !candidates.some(
        (c) => isCandidateWithinProximity(c, target) && isPolygonalGeoJSON(c.geojson)
      )
    ) {
      const rev = await fetchNominatimReverse(target.lat, target.lng, 6, threshold, signal);
      if (rev) candidates.push(rev);
    }
  } else if (target.tier === "region") {
    const regionHits = await fetchNominatimSearch(
      {
        q: target.searchQuery ?? target.name,
        limit: "8",
        polygon_threshold: threshold,
        viewbox: buildViewbox(target.lng, target.lat, 3.0),
      },
      signal
    );
    candidates.push(...regionHits);
  } else if (target.tier === "island") {
    const islandHits = await fetchNominatimSearch(
      {
        q: target.name,
        limit: "8",
        polygon_threshold: threshold,
        viewbox: buildViewbox(target.lng, target.lat, 1.4),
        bounded: "1",
      },
      signal
    );
    candidates.push(...islandHits);
  } else {
    // City / Municipality / Town: reverse-geocode first to disambiguate homonyms
    // (e.g. "San Fernando" in Cebu vs Pampanga vs La Union)
    reverseContext = await fetchNominatimReverse(
      target.lat,
      target.lng,
      10,
      threshold,
      signal
    );

    if (reverseContext && isPolygonalGeoJSON(reverseContext.geojson)) {
      const revName = normalizeName(
        reverseContext.name ?? reverseContext.display_name?.split(",")[0] ?? ""
      );
      const tgtName = normalizeName(target.name);
      const revAddrType = (reverseContext.addresstype ?? "").toLowerCase();
      if (
        isCandidateWithinProximity(reverseContext, target) &&
        ["city", "municipality", "town", "city_district"].includes(revAddrType) &&
        (revName === tgtName || revName.includes(tgtName) || tgtName.includes(revName))
      ) {
        const resolved = finalizeResolvedBoundary(reverseContext, target);
        setCachedBoundary(cacheKey, resolved);
        return resolved;
      }
      candidates.push(reverseContext);
    }

    const parentProvince =
      reverseContext?.address?.province ??
      reverseContext?.address?.state ??
      reverseContext?.address?.region ??
      target.parentHint;

    const baseName = target.searchQuery ?? target.name;
    const scopedQuery = parentProvince ? `${baseName}, ${parentProvince}` : baseName;

    const cityHits = await fetchNominatimSearch(
      {
        q: scopedQuery,
        limit: "10",
        polygon_threshold: threshold,
        viewbox: buildViewbox(target.lng, target.lat, 0.4),
        bounded: "1",
      },
      signal
    );
    candidates.push(...cityHits);

    if (
      parentProvince &&
      !candidates.some(
        (c) => isCandidateWithinProximity(c, target) && isPolygonalGeoJSON(c.geojson)
      )
    ) {
      const localBareHits = await fetchNominatimSearch(
        {
          q: baseName,
          limit: "8",
          polygon_threshold: threshold,
          viewbox: buildViewbox(target.lng, target.lat, 0.4),
          bounded: "1",
        },
        signal
      );
      candidates.push(...localBareHits);
    }
  }

  // Pick the highest-scoring geographically valid candidate
  let bestCandidate: RawBoundaryCandidate | null = null;
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const s = scoreBoundaryCandidate(cand, target);
    if (s > bestScore) {
      bestScore = s;
      bestCandidate = cand;
    }
  }

  let resolved: ResolvedPlaceBoundary;
  if (bestCandidate && Number.isFinite(bestScore) && bestScore > 20) {
    resolved = finalizeResolvedBoundary(bestCandidate, target);
  } else {
    resolved = buildFallbackBoundary(target, reverseContext);
  }

  setCachedBoundary(cacheKey, resolved);
  return resolved;
}

/**
 * Synchronously build a highlighted region boundary from a SearchBar result
 * when Nominatim already returned its inline polygon geometry.
 */
export function buildBoundaryFromSearchResult(
  result: NominatimResult
): ResolvedPlaceBoundary | null {
  if (!isGeographicZoneResult(result) || !result.geojson) {
    return null;
  }

  const tier = mapOsmClassToTier(result.addressType || result.type || result.category);
  const candidate: RawBoundaryCandidate = {
    place_id: result.placeId,
    osm_type: result.osmType,
    osm_id: result.osmId,
    lat: String(result.lat),
    lon: String(result.lon),
    name: result.primaryName,
    display_name: result.displayName,
    category: result.category,
    type: result.type,
    addresstype: result.addressType,
    address: result.address as NominatimAddress | undefined,
    geojson: result.geojson,
  };

  const resolved = finalizeResolvedBoundary(candidate, {
    name: result.primaryName,
    tier,
    osmClass: result.addressType || result.type || result.category,
    lng: result.lon,
    lat: result.lat,
    osmType: result.osmType,
    osmId: result.osmId,
  });

  if (result.osmType && result.osmId) {
    setCachedBoundary(`osm:${result.osmType}:${result.osmId}`, resolved);
  }
  return resolved;
}

/**
 * Resolve the administrative boundary polygon for a SearchBar NominatimResult.
 * Returns null for non-regional point features like mountain peaks, shops, or POIs.
 */
export async function resolveBoundaryForSearchResult(
  result: NominatimResult,
  signal?: AbortSignal
): Promise<ResolvedPlaceBoundary | null> {
  if (!isGeographicZoneResult(result)) {
    return null;
  }

  const immediate = buildBoundaryFromSearchResult(result);
  if (immediate) {
    return immediate;
  }

  const tier = mapOsmClassToTier(result.addressType || result.type || result.category);
  const threshold = getPolygonThreshold(tier);

  if (result.osmType && result.osmId && result.osmType !== "node") {
    const cacheKey = `osm:${result.osmType}:${result.osmId}`;
    const cached = getCachedBoundary(cacheKey);
    if (cached) return cached;

    const lookedUp = await fetchNominatimLookup(
      result.osmType,
      result.osmId,
      threshold,
      signal
    );
    if (lookedUp && isPolygonalGeoJSON(lookedUp.geojson)) {
      const resolved = finalizeResolvedBoundary(lookedUp, {
        name: result.primaryName,
        tier,
        osmClass: result.addressType || result.type,
        lng: result.lon,
        lat: result.lat,
      });
      setCachedBoundary(cacheKey, resolved);
      return resolved;
    }
  }

  return resolvePlaceBoundary(
    {
      name: result.primaryName,
      tier,
      osmClass: result.addressType || result.type || result.category,
      lng: result.lon,
      lat: result.lat,
    },
    signal
  );
}

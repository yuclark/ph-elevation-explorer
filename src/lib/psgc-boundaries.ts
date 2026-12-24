import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon, Position } from "geojson";
import type {
  ClickedPlaceTarget,
  ParentRegionChip,
  PlaceTier,
  ResolvedPlaceBoundary,
} from "./place-boundaries";
import { distancePointToBboxKm, haversineDistanceKm } from "./place-boundaries";
import {
  buildSubdivisionOverlay,
  EMPTY_SUBDIVISION_OVERLAY,
  formatSubdivisionMapLabel,
  type BuiltSubdivisionOverlay,
  type DistrictSchemeKind,
  type PhilippineDistrictsIndex,
  type SubdivisionPolygonUnit,
  type SubdivisionViewMode,
} from "./subdivision-map";
import {
  loadPopulationSummary,
  loadRegionBarangayPopulations,
  lookupBarangayPopulation,
  lookupSummaryPopulation,
  sumMemberPopulations,
  type PopulationSummaryData,
  type RegionBarangayPopulationMap,
} from "./ph-population";

const PSGC_GEOJSON_BASE =
  "https://raw.githubusercontent.com/faeldon/philippines-json-maps/master/latest/geojson";
const PSGC_HIRES_GEOJSON_BASE =
  "https://raw.githubusercontent.com/faeldon/philippines-json-maps/2023-4q/2023/geojson";

const PSGC_2026_TO_2023_PREFIXES: ReadonlyArray<
  readonly [code2026: string, code2023: string, reg2026: string, reg2023: string]
> = [
  ["18045", "6045", "1800000000", "600000000"],
  ["18302", "6302", "1800000000", "600000000"],
  ["18046", "7046", "1800000000", "700000000"],
  ["18061", "7061", "1800000000", "700000000"],
  ["9066", "19066", "900000000", "1900000000"],
];

// Regions whose province composition changed between 2023-4q and 2026-3q (NIR creation & Sulu transfer)
const REGIONS_CHANGED_IN_2026 = new Set([
  "600000000",
  "700000000",
  "900000000",
  "1800000000",
  "1900000000",
]);

// Municipalities with newly created 2024-2026 barangays present only in latest (2026-3q)
const MUNIS_LATEST_ONLY = new Set(["1903617000", "1206318000"]);

const FETCH_TIMEOUT_MS = 12_000;
const MAX_GEOJSON_CACHE = 40;

export interface PsgcRegionEntry {
  code: string;
  name: string;
  bbox: [number, number, number, number]; // [west, south, east, north]
}

export interface PsgcProvDistEntry {
  code: string;
  regCode: string;
  name: string;
  level: string;
  bbox: [number, number, number, number];
}

export interface PsgcMuniCityEntry {
  code: string;
  provCode: string;
  regCode: string;
  name: string;
  level: string;
  bbox: [number, number, number, number];
}

export interface PsgcIndex {
  psgc: string;
  regions: PsgcRegionEntry[];
  provdists: PsgcProvDistEntry[];
  municities: PsgcMuniCityEntry[];
}

interface PsgcGeoProperties {
  adm1_psgc?: number | string;
  adm2_psgc?: number | string;
  adm3_psgc?: number | string;
  adm4_psgc?: number | string;
  adm1_en?: string;
  adm2_en?: string;
  adm3_en?: string;
  adm4_en?: string;
  geo_level?: string | null;
}

type PsgcFeature = Feature<Polygon | MultiPolygon, PsgcGeoProperties>;
type PsgcCollection = FeatureCollection<Polygon | MultiPolygon, PsgcGeoProperties>;

let cachedIndex: PsgcIndex | null = null;
let inflightIndex: Promise<PsgcIndex> | null = null;
let cachedDistrictsIndex: PhilippineDistrictsIndex | null = null;
let inflightDistrictsIndex: Promise<PhilippineDistrictsIndex> | null = null;
const geojsonCache = new Map<string, PsgcCollection>();

function getCachedGeojson(url: string): PsgcCollection | undefined {
  const hit = geojsonCache.get(url);
  if (!hit) return undefined;
  geojsonCache.delete(url);
  geojsonCache.set(url, hit);
  return hit;
}

function setCachedGeojson(url: string, data: PsgcCollection): void {
  if (geojsonCache.has(url)) {
    geojsonCache.delete(url);
  } else if (geojsonCache.size >= MAX_GEOJSON_CACHE) {
    const oldest = geojsonCache.keys().next().value;
    if (oldest !== undefined) geojsonCache.delete(oldest);
  }
  geojsonCache.set(url, data);
}

async function fetchJsonWithTimeout<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  signal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`PSGC fetch failed (${res.status}) for ${url}`);
    }
    return (await res.json()) as T;
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener("abort", onParentAbort);
  }
}

export async function loadPsgcIndex(signal?: AbortSignal): Promise<PsgcIndex> {
  if (cachedIndex) return cachedIndex;
  if (inflightIndex) return inflightIndex;

  inflightIndex = fetchJsonWithTimeout<PsgcIndex>("/data/ph-psgc-index.json", signal)
    .then((data) => {
      cachedIndex = data;
      return data;
    })
    .finally(() => {
      inflightIndex = null;
    });

  return inflightIndex;
}

export function setPsgcIndexForTesting(index: PsgcIndex): void {
  cachedIndex = index;
}

export async function loadDistrictsIndex(
  signal?: AbortSignal
): Promise<PhilippineDistrictsIndex> {
  if (cachedDistrictsIndex) return cachedDistrictsIndex;
  if (inflightDistrictsIndex) return inflightDistrictsIndex;

  inflightDistrictsIndex = fetchJsonWithTimeout<PhilippineDistrictsIndex>(
    "/data/ph-districts.json",
    signal
  )
    .then((data) => {
      cachedDistrictsIndex = data;
      return data;
    })
    .finally(() => {
      inflightDistrictsIndex = null;
    });

  return inflightDistrictsIndex;
}

export function setDistrictsIndexForTesting(index: PhilippineDistrictsIndex | null): void {
  cachedDistrictsIndex = index;
}

export function resolveHiresGeojsonSpec(medresRelPath: string): {
  hiresUrl: string;
  remap2023To2026?: readonly [code2026: string, code2023: string, reg2026: string, reg2023: string];
} | null {
  if (!medresRelPath.includes("/medres/") || !medresRelPath.endsWith(".0.01.json")) {
    return null;
  }

  // Keep region-level province collections on latest/medres for regions reorganized in 2024-2026
  const regMatch = /^regions\/medres\/provdists-region-(\d+)\.0\.01\.json$/.exec(medresRelPath);
  if (regMatch) {
    if (REGIONS_CHANGED_IN_2026.has(regMatch[1])) return null;
    return {
      hiresUrl: `${PSGC_HIRES_GEOJSON_BASE}/regions/hires/provdists-region-${regMatch[1]}.0.1.json`,
    };
  }

  // Province -> Cities/Municipalities
  const provMatch = /^provdists\/medres\/municities-provdist-(\d+)\.0\.01\.json$/.exec(
    medresRelPath
  );
  if (provMatch) {
    const code = provMatch[1];
    // SGA BARMM was reorganized into 8 municipalities in 2024; prefer latest
    if (code === "1999900000") return null;
    for (const mapping of PSGC_2026_TO_2023_PREFIXES) {
      if (code.startsWith(mapping[0])) {
        const code2023 = mapping[1] + code.slice(mapping[0].length);
        return {
          hiresUrl: `${PSGC_HIRES_GEOJSON_BASE}/provdists/hires/municities-provdist-${code2023}.0.1.json`,
          remap2023To2026: mapping,
        };
      }
    }
    return {
      hiresUrl: `${PSGC_HIRES_GEOJSON_BASE}/provdists/hires/municities-provdist-${code}.0.1.json`,
    };
  }

  // City/Municipality -> Barangays
  const muniMatch = /^municities\/medres\/bgysubmuns-municity-(\d+)\.0\.01\.json$/.exec(
    medresRelPath
  );
  if (muniMatch) {
    const code = muniMatch[1];
    if (MUNIS_LATEST_ONLY.has(code) || code.startsWith("19999")) return null;
    for (const mapping of PSGC_2026_TO_2023_PREFIXES) {
      if (code.startsWith(mapping[0])) {
        const code2023 = mapping[1] + code.slice(mapping[0].length);
        return {
          hiresUrl: `${PSGC_HIRES_GEOJSON_BASE}/municities/hires/bgysubmuns-municity-${code2023}.0.1.json`,
          remap2023To2026: mapping,
        };
      }
    }
    return {
      hiresUrl: `${PSGC_HIRES_GEOJSON_BASE}/municities/hires/bgysubmuns-municity-${code}.0.1.json`,
    };
  }

  return null;
}

function remap2023CollectionTo2026(
  fc: PsgcCollection,
  mapping: readonly [code2026: string, code2023: string, reg2026: string, reg2023: string]
): PsgcCollection {
  const [prefix2026, prefix2023, reg2026, reg2023] = mapping;
  const rewrite = (val: number | string | undefined): number | string | undefined => {
    if (val === undefined || val === null) return val;
    const s = String(val);
    if (s === reg2023) return reg2026;
    if (s.startsWith(prefix2023)) return prefix2026 + s.slice(prefix2023.length);
    return val;
  };
  return {
    type: "FeatureCollection",
    features: fc.features.map((feat) => ({
      ...feat,
      properties: {
        ...feat.properties,
        adm1_psgc: rewrite(feat.properties?.adm1_psgc),
        adm2_psgc: rewrite(feat.properties?.adm2_psgc),
        adm3_psgc: rewrite(feat.properties?.adm3_psgc),
        adm4_psgc: rewrite(feat.properties?.adm4_psgc),
      },
    })),
  };
}

async function fetchPsgcGeojson(
  primaryRelPath: string,
  fallbackRelPath?: string,
  signal?: AbortSignal,
  options?: { preferHires?: boolean }
): Promise<PsgcCollection> {
  const preferHires = options?.preferHires ?? true;
  const hiresSpec = preferHires ? resolveHiresGeojsonSpec(primaryRelPath) : null;

  if (hiresSpec) {
    const cacheKey = `hires:${primaryRelPath}`;
    const cachedHires = getCachedGeojson(cacheKey);
    if (cachedHires) return cachedHires;

    try {
      const raw = await fetchJsonWithTimeout<PsgcCollection>(hiresSpec.hiresUrl, signal);
      const data = hiresSpec.remap2023To2026
        ? remap2023CollectionTo2026(raw, hiresSpec.remap2023To2026)
        : raw;
      setCachedGeojson(cacheKey, data);
      return data;
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      // Fall through cleanly to latest/medres
    }
  }

  const primaryUrl = `${PSGC_GEOJSON_BASE}/${primaryRelPath}`;
  const cached = getCachedGeojson(primaryUrl);
  if (cached) return cached;

  try {
    const data = await fetchJsonWithTimeout<PsgcCollection>(primaryUrl, signal);
    setCachedGeojson(primaryUrl, data);
    return data;
  } catch (err) {
    if ((err as Error).name === "AbortError" || !fallbackRelPath) throw err;
    const fallbackUrl = `${PSGC_GEOJSON_BASE}/${fallbackRelPath}`;
    const cachedFb = getCachedGeojson(fallbackUrl);
    if (cachedFb) return cachedFb;
    const data = await fetchJsonWithTimeout<PsgcCollection>(fallbackUrl, signal);
    setCachedGeojson(fallbackUrl, data);
    return data;
  }
}

export function normalizePsgcName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\((pob\.?|poblacion|not a province)\)/gi, " ")
    .replace(/\b(barangay|brgy\.?|bgy\.?)\s+/g, "")
    .replace(/\b(city of|municipality of|province of)\s+/g, "")
    .replace(/\s+(city|province|municipality)\b/g, "")
    .replace(/\bsta\.?\b/g, "santa")
    .replace(/\bsto\.?\b/g, "santo")
    .replace(/\bmt\.?\b/g, "mount")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatCleanRegionName(psgcRegionName: string): string {
  const paren = /\(([^)]+)\)/.exec(psgcRegionName);
  if (paren && paren[1]) {
    const inner = paren[1].trim();
    if (inner === "NCR") return "Metro Manila";
    if (inner === "CAR") return "Cordillera";
    if (inner === "BARMM") return "Bangsamoro";
    if (inner === "NIR") return "Negros Island Region";
    return inner;
  }
  return psgcRegionName.trim();
}

function formatCleanMuniName(raw: string): string {
  const trimmed = raw.trim();
  if (/^City of Manila$/i.test(trimmed)) return "Manila";
  const cityOf = /^City of (.+)$/i.exec(trimmed);
  if (cityOf) {
    const base = cityOf[1].trim();
    return /\bcity$/i.test(base) ? base : `${base} City`;
  }
  return trimmed;
}

function isNcrDistrict(prov: PsgcProvDistEntry): boolean {
  return prov.level === "Dist" || /not a province/i.test(prov.name);
}

function regionNameMatches(regionName: string, query: string): boolean {
  const q = normalizePsgcName(query);
  if (!q) return false;
  const full = normalizePsgcName(regionName);
  const clean = normalizePsgcName(formatCleanRegionName(regionName));

  if (q === "metro manila" || q === "ncr" || q === "national capital") {
    return full.includes("national capital");
  }
  if (q === "cordillera" || q === "car") {
    return full.includes("cordillera");
  }
  if (q === "bangsamoro" || q === "barmm") {
    return full.includes("bangsamoro") || full.includes("barmm");
  }
  if (q === "nir" || q === "negros island") {
    return full.includes("negros island");
  }
  return (
    full === q ||
    clean === q ||
    full.includes(q) ||
    clean.includes(q) ||
    q.includes(clean)
  );
}

function nameMatchStrength(candidateName: string, targetName: string): number {
  const c = normalizePsgcName(candidateName);
  const t = normalizePsgcName(targetName);
  if (!c || !t) return 0;
  if (c === t) return 3;
  // Handle "Tondo I/II" vs "Tondo" or "Barangay 649" vs "Barangay 649, Zone 68"
  if (c.startsWith(t + " ") || t.startsWith(c + " ")) return 2;
  if (c.includes(t) || t.includes(c)) return 1;
  return 0;
}

function toSouthNorthWestEast(
  bbox: [number, number, number, number]
): [number, number, number, number] {
  // PSGC index stores [west, south, east, north] -> convert to [south, north, west, east]
  return [bbox[1], bbox[3], bbox[0], bbox[2]];
}

function pointInRing(lng: number, lat: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygonRings(lng: number, lat: number, rings: Position[][]): boolean {
  if (rings.length === 0 || !pointInRing(lng, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lng, lat, rings[i])) return false;
  }
  return true;
}

export function isPointInGeometry(
  lng: number,
  lat: number,
  geometry: Polygon | MultiPolygon
): boolean {
  if (geometry.type === "Polygon") {
    return pointInPolygonRings(lng, lat, geometry.coordinates);
  }
  for (const poly of geometry.coordinates) {
    if (pointInPolygonRings(lng, lat, poly)) return true;
  }
  return false;
}

function computeBounds(
  geometry: Polygon | MultiPolygon,
  fallbackLng: number,
  fallbackLat: number
): [[number, number], [number, number]] {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const visit = (ring: Position[]) => {
    for (const c of ring) {
      const lng = c[0];
      const lat = c[1];
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  };

  if (geometry.type === "Polygon") {
    for (const r of geometry.coordinates) visit(r);
  } else {
    for (const p of geometry.coordinates) {
      for (const r of p) visit(r);
    }
  }

  if (!Number.isFinite(minLng)) {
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

function isPolygonal(geom: unknown): geom is Polygon | MultiPolygon {
  const g = geom as { type?: string; coordinates?: unknown } | null;
  return (
    !!g &&
    (g.type === "Polygon" || g.type === "MultiPolygon") &&
    Array.isArray(g.coordinates) &&
    g.coordinates.length > 0
  );
}

export interface SubdivisionItem {
  code: string;
  name: string;
  tier: PlaceTier;
  levelTag: string; // "PROV" | "CITY" | "MUN" | "BRGY" | "AREA"
  center: [number, number]; // [lng, lat]
  bounds: [[number, number], [number, number]];
  geometry?: Polygon | MultiPolygon;
  population?: number | null;
  isSpecialArea?: boolean;
  parentMuniCode?: string;
  parentMuniName?: string;
}

export interface DistrictSubdivisionGroup {
  id: string;
  name: string;
  tag: string;
  independentCity?: boolean;
  memberItems: SubdivisionItem[];
  center: [number, number];
  bounds: [[number, number], [number, number]];
  geometry?: Polygon | MultiPolygon;
  population?: number | null;
}

export interface SubdivisionListResult {
  parentCode: string;
  parentName: string;
  parentTier: PlaceTier;
  parentParents: ParentRegionChip[];
  parentPopulation?: number | null;
  childLabel: string; // e.g. "Provinces" | "Cities & Municipalities" | "Barangays"
  items: SubdivisionItem[];
  specialAreas?: SubdivisionItem[];
  supportsDistricts?: boolean;
  districtSchemeKind?: DistrictSchemeKind;
  districtGroups?: DistrictSubdivisionGroup[];
}

const naturalCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export function compareSubdivisionNames(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

function buildResolved(params: {
  id: string;
  psgcCode?: string;
  name: string;
  tier: PlaceTier;
  geometry: Polygon | MultiPolygon;
  parents: ParentRegionChip[];
  fallbackLng: number;
  fallbackLat: number;
}): ResolvedPlaceBoundary {
  const bounds = computeBounds(params.geometry, params.fallbackLng, params.fallbackLat);
  const center: [number, number] = [
    (bounds[0][0] + bounds[1][0]) / 2,
    (bounds[0][1] + bounds[1][1]) / 2,
  ];
  const subtitle =
    params.parents.length > 0
      ? params.parents.map((p) => p.name).join(" · ")
      : "Philippines";

  return {
    id: params.id,
    psgcCode: params.psgcCode,
    name: params.name,
    displayName: `${params.name}, ${subtitle}`,
    subtitle,
    tier: params.tier,
    center,
    bounds,
    geometry: params.geometry,
    isApproximate: false,
    parents: params.parents,
  };
}

/**
 * Resolve exact official 2026-Q3 PSA/NAMRIA administrative boundaries for
 * any Philippine Region, Province, City, Municipality, or Barangay.
 * Returns null if the target is not a PSGC administrative area (e.g. an island).
 */
export async function resolvePsgcBoundary(
  target: ClickedPlaceTarget,
  signal?: AbortSignal
): Promise<ResolvedPlaceBoundary | null> {
  if (target.psgcCode && target.tier === "barangay") {
    const cachedBgy = getOfficialBarangayBoundaryByCode(target.psgcCode);
    if (cachedBgy) return cachedBgy;
  }

  const index = await loadPsgcIndex(signal);
  const regionByCode = new Map(index.regions.map((r) => [r.code, r]));
  const provByCode = new Map(index.provdists.map((p) => [p.code, p]));

  const normTarget = normalizePsgcName(target.name);
  const isMetroManilaQuery =
    normTarget === "metro manila" ||
    normTarget === "ncr" ||
    normTarget === "national capital";

  // 1. REGION (or Metro Manila / NCR)
  if (target.tier === "region" || isMetroManilaQuery) {
    const matched = index.regions.find((r) => regionNameMatches(r.name, target.name));
    if (!matched) return null;

    const countryFc = await fetchPsgcGeojson(
      "country/lowres/country.0.001.json",
      undefined,
      signal
    );
    const feat = countryFc.features.find(
      (f) => String(f.properties?.adm1_psgc) === matched.code
    );
    if (!feat || !isPolygonal(feat.geometry)) return null;

    const cleanName = isMetroManilaQuery
      ? "Metro Manila"
      : formatCleanRegionName(matched.name);

    return buildResolved({
      id: `psgc-reg-${matched.code}`,
      psgcCode: matched.code,
      name: cleanName,
      tier: "region",
      geometry: feat.geometry,
      parents: [],
      fallbackLng: target.lng,
      fallbackLat: target.lat,
    });
  }

  // 2. PROVINCE (also match island-provinces when OSM island labels overlap e.g. Cebu, Bohol, Palawan)
  if (target.tier === "province" || target.tier === "island") {
    let bestProv: PsgcProvDistEntry | null = null;
    let bestScore = -Infinity;

    for (const p of index.provdists) {
      if (isNcrDistrict(p)) continue;
      const strength = nameMatchStrength(p.name, target.name);
      // For OSM island labels, require an exact province-name match (e.g. "Bohol", "Cebu", "Palawan")
      if (target.tier === "island" ? strength < 3 : strength === 0) continue;

      const edgeKm = distancePointToBboxKm(
        target.lng,
        target.lat,
        toSouthNorthWestEast(p.bbox)
      );
      if (edgeKm > (target.tier === "island" ? 40 : 80)) continue;

      const score = strength * 100 - edgeKm;
      if (score > bestScore) {
        bestScore = score;
        bestProv = p;
      }
    }

    if (!bestProv) return null;

    const regFc = await fetchPsgcGeojson(
      `regions/medres/provdists-region-${bestProv.regCode}.0.01.json`,
      `regions/lowres/provdists-region-${bestProv.regCode}.0.001.json`,
      signal
    );
    const feat = regFc.features.find(
      (f) => String(f.properties?.adm2_psgc) === bestProv.code
    );
    if (!feat || !isPolygonal(feat.geometry)) return null;

    const reg = regionByCode.get(bestProv.regCode);
    const parents: ParentRegionChip[] = reg
      ? [
          {
            name: formatCleanRegionName(reg.name),
            tier: "region",
            lng: (reg.bbox[0] + reg.bbox[2]) / 2,
            lat: (reg.bbox[1] + reg.bbox[3]) / 2,
          },
        ]
      : [];

    return buildResolved({
      id: `psgc-prov-${bestProv.code}`,
      psgcCode: bestProv.code,
      name: bestProv.name,
      tier: "province",
      geometry: feat.geometry,
      parents,
      fallbackLng: target.lng,
      fallbackLat: target.lat,
    });
  }

  // 3. CITY / MUNICIPALITY
  if (target.tier === "city" || target.tier === "municipality") {
    const nearbyMatches = index.municities
      .map((m) => {
        const edgeKm = distancePointToBboxKm(
          target.lng,
          target.lat,
          toSouthNorthWestEast(m.bbox)
        );
        const strength = nameMatchStrength(m.name, target.name);
        const cx = (m.bbox[0] + m.bbox[2]) / 2;
        const cy = (m.bbox[1] + m.bbox[3]) / 2;
        const centerKm = haversineDistanceKm(target.lng, target.lat, cx, cy);
        return { m, edgeKm, centerKm, strength };
      })
      .filter((x) => x.edgeKm <= 22 && (x.strength > 0 || x.edgeKm === 0))
      .sort((a, b) => {
        const sa = a.strength * 200 - a.edgeKm * 8 - a.centerKm * 0.5;
        const sb = b.strength * 200 - b.edgeKm * 8 - b.centerKm * 0.5;
        return sb - sa;
      });

    // Try top matching municipalities (prioritizing name matches, then exact enclosing polygon)
    const triedProvCodes = new Set<string>();
    const fetchedByProv = new Map<string, PsgcCollection>();

    const getProvCollection = async (provCode: string) => {
      if (fetchedByProv.has(provCode)) return fetchedByProv.get(provCode)!;
      triedProvCodes.add(provCode);
      const fc = await fetchPsgcGeojson(
        `provdists/medres/municities-provdist-${provCode}.0.01.json`,
        `provdists/lowres/municities-provdist-${provCode}.0.001.json`,
        signal
      );
      fetchedByProv.set(provCode, fc);
      return fc;
    };

    let selectedFeat: PsgcFeature | null = null;
    let selectedEntry: PsgcMuniCityEntry | null = null;

    for (const cand of nearbyMatches.slice(0, 6)) {
      if (triedProvCodes.size >= 3 && !fetchedByProv.has(cand.m.provCode)) continue;
      const fc = await getProvCollection(cand.m.provCode);
      const feat = fc.features.find(
        (f) => String(f.properties?.adm3_psgc) === cand.m.code
      );
      if (!feat || !isPolygonal(feat.geometry)) continue;

      const containsPt = isPointInGeometry(target.lng, target.lat, feat.geometry);
      if (cand.strength >= 2 && (containsPt || cand.edgeKm <= 8)) {
        selectedFeat = feat;
        selectedEntry = cand.m;
        break;
      }
      if (!selectedFeat && (cand.strength >= 1 || containsPt)) {
        selectedFeat = feat;
        selectedEntry = cand.m;
        if (cand.strength >= 1 && containsPt) break;
      }
    }

    if (!selectedFeat || !selectedEntry) return null;

    const prov = provByCode.get(selectedEntry.provCode);
    const reg = regionByCode.get(selectedEntry.regCode);
    const parents: ParentRegionChip[] = [];

    if (prov && !isNcrDistrict(prov)) {
      parents.push({
        name: prov.name,
        tier: "province",
        lng: (prov.bbox[0] + prov.bbox[2]) / 2,
        lat: (prov.bbox[1] + prov.bbox[3]) / 2,
      });
    }
    if (reg) {
      parents.push({
        name: formatCleanRegionName(reg.name),
        tier: "region",
        lng: (reg.bbox[0] + reg.bbox[2]) / 2,
        lat: (reg.bbox[1] + reg.bbox[3]) / 2,
      });
    }

    const tier: PlaceTier =
      selectedEntry.level === "City" || /\bcity\b/i.test(selectedEntry.name)
        ? "city"
        : "municipality";

    return buildResolved({
      id: `psgc-muni-${selectedEntry.code}`,
      psgcCode: selectedEntry.code,
      name: formatCleanMuniName(selectedEntry.name),
      tier,
      geometry: selectedFeat.geometry,
      parents,
      fallbackLng: target.lng,
      fallbackLat: target.lat,
    });
  }

  // 4. BARANGAY (or generic local place inside a Philippine municipality/city)
  const candidateMunis = index.municities
    .map((m) => {
      const edgeKm = distancePointToBboxKm(
        target.lng,
        target.lat,
        toSouthNorthWestEast(m.bbox)
      );
      const cx = (m.bbox[0] + m.bbox[2]) / 2;
      const cy = (m.bbox[1] + m.bbox[3]) / 2;
      const centerKm = haversineDistanceKm(target.lng, target.lat, cx, cy);
      return { m, edgeKm, centerKm };
    })
    .filter((x) => x.edgeKm <= 4)
    .sort((a, b) => a.edgeKm - b.edgeKm || a.centerKm - b.centerKm)
    .slice(0, 4);

  if (candidateMunis.length === 0) return null;

  let bestNameMatch: {
    feat: PsgcFeature;
    muni: PsgcMuniCityEntry;
    score: number;
  } | null = null;

  for (const { m } of candidateMunis) {
    let bgyFc: PsgcCollection;
    try {
      bgyFc = await fetchPsgcGeojson(
        `municities/medres/bgysubmuns-municity-${m.code}.0.01.json`,
        `municities/lowres/bgysubmuns-municity-${m.code}.0.001.json`,
        signal
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      continue;
    }

    for (const feat of bgyFc.features) {
      if (!isPolygonal(feat.geometry)) continue;
      const rawName = String(feat.properties?.adm4_en ?? "").trim();
      if (!rawName) continue;

      const geoLevel = String(feat.properties?.geo_level ?? "");
      const strength = nameMatchStrength(rawName, target.name);
      if (strength === 0) continue;

      const containsPt = isPointInGeometry(target.lng, target.lat, feat.geometry);
      const bounds = computeBounds(feat.geometry, target.lng, target.lat);
      const edgeKm = distancePointToBboxKm(target.lng, target.lat, [
        bounds[0][1],
        bounds[1][1],
        bounds[0][0],
        bounds[1][0],
      ]);
      if (edgeKm > 8) continue;

      const levelBonus = geoLevel === "Bgy" ? 25 : geoLevel === "SubMun" ? 15 : 0;
      const score = strength * 120 + (containsPt ? 100 : 0) + levelBonus - edgeKm * 12;

      if (!bestNameMatch || score > bestNameMatch.score) {
        bestNameMatch = { feat, muni: m, score };
      }
    }

    // Short-circuit immediately on an exact enclosing name match!
    if (bestNameMatch && bestNameMatch.score >= 440) {
      break;
    }
  }

  // Never fall back to an enclosing barangay if the clicked place name
  // does not match any official barangay (e.g., subdivisions, sitios, or districts).
  if (!bestNameMatch) return null;

  const { feat, muni } = bestNameMatch;
  const rawBgyName = String(feat.properties?.adm4_en ?? target.name).trim();
  const prov = provByCode.get(muni.provCode);
  const reg = regionByCode.get(muni.regCode);

  const parents: ParentRegionChip[] = [
    {
      name: formatCleanMuniName(muni.name),
      tier:
        muni.level === "City" || /\bcity\b/i.test(muni.name) ? "city" : "municipality",
      lng: (muni.bbox[0] + muni.bbox[2]) / 2,
      lat: (muni.bbox[1] + muni.bbox[3]) / 2,
    },
  ];
  if (prov && !isNcrDistrict(prov)) {
    parents.push({
      name: prov.name,
      tier: "province",
      lng: (prov.bbox[0] + prov.bbox[2]) / 2,
      lat: (prov.bbox[1] + prov.bbox[3]) / 2,
    });
  }
  if (reg) {
    parents.push({
      name: formatCleanRegionName(reg.name),
      tier: "region",
      lng: (reg.bbox[0] + reg.bbox[2]) / 2,
      lat: (reg.bbox[1] + reg.bbox[3]) / 2,
    });
  }

  const psgcCode = String(feat.properties?.adm4_psgc ?? rawBgyName);
  return buildResolved({
    id: `psgc-bgy-${psgcCode}`,
    psgcCode,
    name: rawBgyName,
    tier: "barangay",
    geometry: feat.geometry,
    parents: parents.slice(0, 3),
    fallbackLng: target.lng,
    fallbackLat: target.lat,
  });
}

function findPsgcRegionForBoundary(
  index: PsgcIndex,
  boundary: ResolvedPlaceBoundary
): PsgcRegionEntry | null {
  if (boundary.psgcCode) {
    const byCode = index.regions.find((r) => r.code === boundary.psgcCode);
    if (byCode) return byCode;
  }
  return index.regions.find((r) => regionNameMatches(r.name, boundary.name)) ?? null;
}

function findPsgcProvinceForBoundary(
  index: PsgcIndex,
  boundary: ResolvedPlaceBoundary
): PsgcProvDistEntry | null {
  if (boundary.psgcCode) {
    const byCode = index.provdists.find((p) => p.code === boundary.psgcCode);
    if (byCode) return byCode;
  }
  let best: PsgcProvDistEntry | null = null;
  let bestScore = -Infinity;
  for (const p of index.provdists) {
    if (isNcrDistrict(p)) continue;
    const strength = nameMatchStrength(p.name, boundary.name);
    if (strength === 0) continue;
    const edgeKm = distancePointToBboxKm(
      boundary.center[0],
      boundary.center[1],
      toSouthNorthWestEast(p.bbox)
    );
    if (edgeKm > 80) continue;
    const score = strength * 100 - edgeKm;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

function findPsgcMuniCityForBoundary(
  index: PsgcIndex,
  boundary: ResolvedPlaceBoundary
): PsgcMuniCityEntry | null {
  if (boundary.psgcCode) {
    const byCode = index.municities.find((m) => m.code === boundary.psgcCode);
    if (byCode) return byCode;
  }
  let best: PsgcMuniCityEntry | null = null;
  let bestScore = -Infinity;
  for (const m of index.municities) {
    const strength = nameMatchStrength(m.name, boundary.name);
    if (strength === 0) continue;
    const edgeKm = distancePointToBboxKm(
      boundary.center[0],
      boundary.center[1],
      toSouthNorthWestEast(m.bbox)
    );
    if (edgeKm > 25) continue;
    const cx = (m.bbox[0] + m.bbox[2]) / 2;
    const cy = (m.bbox[1] + m.bbox[3]) / 2;
    const centerKm = haversineDistanceKm(boundary.center[0], boundary.center[1], cx, cy);
    const score = strength * 200 - edgeKm * 8 - centerKm * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

function bboxToCenterAndBounds(bbox: [number, number, number, number]): {
  center: [number, number];
  bounds: [[number, number], [number, number]];
} {
  return {
    center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2],
    bounds: [
      [bbox[0], bbox[1]],
      [bbox[2], bbox[3]],
    ],
  };
}

const NCR_DISTRICT_LABELS: Record<string, { name: string; mapLabel: string }> = {
  "1303900000": { name: "1st District (Manila)", mapLabel: "1st District\nManila" },
  "1307400000": { name: "2nd District (Eastern Manila)", mapLabel: "2nd District\nEastern" },
  "1307500000": { name: "3rd District (CAMANAVA)", mapLabel: "3rd District\nCAMANAVA" },
  "1307600000": { name: "4th District (Southern Manila)", mapLabel: "4th District\nSouthern" },
};

function combineItemBounds(
  items: ReadonlyArray<{ bounds: [[number, number], [number, number]] }>,
  fallback: [[number, number], [number, number]]
): {
  bounds: [[number, number], [number, number]];
  center: [number, number];
} {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const item of items) {
    if (item.bounds[0][0] < minLng) minLng = item.bounds[0][0];
    if (item.bounds[0][1] < minLat) minLat = item.bounds[0][1];
    if (item.bounds[1][0] > maxLng) maxLng = item.bounds[1][0];
    if (item.bounds[1][1] > maxLat) maxLat = item.bounds[1][1];
  }
  const bounds: [[number, number], [number, number]] = Number.isFinite(minLng)
    ? [
        [minLng, minLat],
        [maxLng, maxLat],
      ]
    : fallback;
  return {
    bounds,
    center: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2],
  };
}

/**
 * Load child administrative subdivisions for a selected Region, Province, City,
 * or Municipality so users can browse and click through them in the left sidebar:
 * - Region (NCR/Metro Manila) -> all 17 Cities & Municipalities (+ 4 official NCR Districts)
 * - Region (other) -> all Provinces
 * - Province -> all Cities & Municipalities (+ official Legislative / Provincial Board Districts)
 * - City / Municipality -> all official Barangays (+ official SubMun Districts for Manila)
 */
export async function loadSubdivisionsForBoundary(
  boundary: ResolvedPlaceBoundary,
  signal?: AbortSignal
): Promise<SubdivisionListResult | null> {
  if (boundary.tier === "barangay" || boundary.tier === "island" || boundary.tier === "place") {
    return null;
  }

  const index = await loadPsgcIndex(signal);
  const regionByCode = new Map(index.regions.map((r) => [r.code, r]));
  const provByCode = new Map(index.provdists.map((p) => [p.code, p]));
  let popSummary: PopulationSummaryData | null = null;
  try {
    popSummary = await loadPopulationSummary(signal);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
  }

  // REGION -> Provinces (or directly Cities & Municipalities for Metro Manila / NCR)
  if (boundary.tier === "region") {
    const reg = findPsgcRegionForBoundary(index, boundary);
    if (!reg) return null;

    const isNcr = reg.code === "1300000000" || /national capital/i.test(reg.name);
    if (isNcr) {
      const ncrRawMunis = index.municities.filter((m) => m.regCode === reg.code);
      const ncrMunis = ncrRawMunis
        .map((m): SubdivisionItem => {
          const { center, bounds } = bboxToCenterAndBounds(m.bbox);
          const isCity = m.level === "City" || /\bcity\b/i.test(m.name);
          return {
            code: m.code,
            name: formatCleanMuniName(m.name),
            tier: isCity ? "city" : "municipality",
            levelTag: isCity ? "CITY" : "MUN",
            center,
            bounds,
            population: lookupSummaryPopulation(
              popSummary,
              isCity ? "city" : "municipality",
              m.code
            ),
          };
        })
        .sort((a, b) => compareSubdivisionNames(a.name, b.name));

      const muniItemByCode = new Map(ncrMunis.map((i) => [i.code, i]));
      const ncrDistGroups: DistrictSubdivisionGroup[] = index.provdists
        .filter((p) => p.regCode === reg.code && isNcrDistrict(p))
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((dist) => {
          const memberItems = ncrRawMunis
            .filter((m) => m.provCode === dist.code)
            .map((m) => muniItemByCode.get(m.code))
            .filter((item): item is SubdivisionItem => Boolean(item))
            .sort((a, b) => compareSubdivisionNames(a.name, b.name));
          const { center, bounds } = bboxToCenterAndBounds(dist.bbox);
          const labelInfo = NCR_DISTRICT_LABELS[dist.code];
          return {
            id: dist.code,
            name: labelInfo?.name ?? dist.name.replace(/\s*\(Not a Province\)/i, "").trim(),
            tag: "NCR Dist.",
            memberItems,
            center,
            bounds,
            population:
              sumMemberPopulations(memberItems) ??
              lookupSummaryPopulation(popSummary, "province", dist.code),
          };
        });

      return {
        parentCode: reg.code,
        parentName: "Metro Manila",
        parentTier: "region",
        parentParents: [],
        parentPopulation:
          lookupSummaryPopulation(popSummary, "region", reg.code) ??
          sumMemberPopulations(ncrMunis),
        childLabel: "Cities & Municipalities",
        items: ncrMunis,
        supportsDistricts: ncrDistGroups.length > 0,
        districtSchemeKind: ncrDistGroups.length > 0 ? "ncr" : undefined,
        districtGroups: ncrDistGroups.length > 0 ? ncrDistGroups : undefined,
      };
    }

    const provs = index.provdists
      .filter((p) => p.regCode === reg.code && !isNcrDistrict(p))
      .map((p): SubdivisionItem => {
        const { center, bounds } = bboxToCenterAndBounds(p.bbox);
        const childMuniPop = sumMemberPopulations(
          index.municities
            .filter((m) => m.provCode === p.code)
            .map((m) => ({
              population: lookupSummaryPopulation(popSummary, "municipality", m.code),
            }))
        );
        const directProvPop = lookupSummaryPopulation(popSummary, "province", p.code);
        return {
          code: p.code,
          name: p.name,
          tier: "province",
          levelTag: "PROV",
          center,
          bounds,
          population:
            childMuniPop !== null && (directProvPop === null || childMuniPop > directProvPop)
              ? childMuniPop
              : directProvPop,
        };
      })
      .sort((a, b) => compareSubdivisionNames(a.name, b.name));

    return {
      parentCode: reg.code,
      parentName: formatCleanRegionName(reg.name),
      parentTier: "region",
      parentParents: [],
      parentPopulation:
        lookupSummaryPopulation(popSummary, "region", reg.code) ??
        sumMemberPopulations(provs),
      childLabel: "Provinces",
      items: provs,
      supportsDistricts: false,
    };
  }

  // PROVINCE -> Cities & Municipalities (+ official Congressional / Provincial Board Districts)
  if (boundary.tier === "province") {
    const prov = findPsgcProvinceForBoundary(index, boundary);
    if (!prov) return null;

    const reg = regionByCode.get(prov.regCode);
    const parentParents: ParentRegionChip[] = reg
      ? [
          {
            name: formatCleanRegionName(reg.name),
            tier: "region",
            lng: (reg.bbox[0] + reg.bbox[2]) / 2,
            lat: (reg.bbox[1] + reg.bbox[3]) / 2,
          },
        ]
      : [];

    const munis = index.municities
      .filter((m) => m.provCode === prov.code)
      .map((m): SubdivisionItem => {
        const { center, bounds } = bboxToCenterAndBounds(m.bbox);
        const isCity = m.level === "City" || /\bcity\b/i.test(m.name);
        return {
          code: m.code,
          name: formatCleanMuniName(m.name),
          tier: isCity ? "city" : "municipality",
          levelTag: isCity ? "CITY" : "MUN",
          center,
          bounds,
          population: lookupSummaryPopulation(
            popSummary,
            isCity ? "city" : "municipality",
            m.code
          ),
        };
      })
      .sort((a, b) => compareSubdivisionNames(a.name, b.name));

    let districtGroups: DistrictSubdivisionGroup[] | undefined;
    let districtSchemeKind: DistrictSchemeKind | undefined;
    try {
      const distIdx = await loadDistrictsIndex(signal);
      const provDistRec = distIdx.provinces[prov.code];
      if (provDistRec && provDistRec.districts.length >= 2) {
        const itemByCode = new Map(munis.map((m) => [m.code, m]));
        const fallbackBounds = bboxToCenterAndBounds(prov.bbox).bounds;
        const built = provDistRec.districts
          .map((d): DistrictSubdivisionGroup | null => {
            const memberItems = d.muniCodes
              .map((c) => itemByCode.get(c))
              .filter((x): x is SubdivisionItem => Boolean(x))
              .sort((a, b) => compareSubdivisionNames(a.name, b.name));
            if (memberItems.length === 0) return null;
            const { bounds, center } = combineItemBounds(memberItems, fallbackBounds);
            return {
              id: d.id,
              name: d.name,
              tag: d.tag,
              independentCity: d.independentCity,
              memberItems,
              center,
              bounds,
              population: sumMemberPopulations(memberItems),
            };
          })
          .filter((x): x is DistrictSubdivisionGroup => Boolean(x));

        if (built.length >= 2) {
          districtGroups = built;
          districtSchemeKind = provDistRec.kind;
        }
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      // Non-fatal: continue with standard Cities & Municipalities list
    }

    const directProvPop = lookupSummaryPopulation(popSummary, "province", prov.code);
    const sumMuniPop = sumMemberPopulations(munis);

    return {
      parentCode: prov.code,
      parentName: prov.name,
      parentTier: "province",
      parentParents,
      parentPopulation:
        sumMuniPop !== null && (directProvPop === null || sumMuniPop > directProvPop)
          ? sumMuniPop
          : directProvPop,
      childLabel: "Cities & Municipalities",
      items: munis,
      supportsDistricts: Boolean(districtGroups && districtGroups.length >= 2),
      districtSchemeKind,
      districtGroups,
    };
  }

  // CITY / MUNICIPALITY -> Official Barangays (with pre-loaded exact geometries) + SubMun districts if present
  const muni = findPsgcMuniCityForBoundary(index, boundary);
  if (!muni) return null;

  const [bgyFc, regBgyPops] = await Promise.all([
    fetchPsgcGeojson(
      `municities/medres/bgysubmuns-municity-${muni.code}.0.01.json`,
      `municities/lowres/bgysubmuns-municity-${muni.code}.0.001.json`,
      signal
    ),
    loadRegionBarangayPopulations(muni.regCode, signal).catch((err): RegionBarangayPopulationMap => {
      if ((err as Error).name === "AbortError") throw err;
      return {};
    }),
  ]);

  // City of Manila's 14 SubMun district polygons live in latest/medres while 2023-4q hires has sharper barangays
  let extraSubMunFeatures: PsgcFeature[] = [];
  if (
    muni.code === "1380600000" &&
    !bgyFc.features.some((f) => String(f.properties?.geo_level ?? "") === "SubMun")
  ) {
    try {
      const latestManila = await fetchPsgcGeojson(
        `municities/medres/bgysubmuns-municity-${muni.code}.0.01.json`,
        undefined,
        signal,
        { preferHires: false }
      );
      extraSubMunFeatures = latestManila.features.filter(
        (f) => String(f.properties?.geo_level ?? "") === "SubMun"
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
    }
  }

  const prov = provByCode.get(muni.provCode);
  const reg = regionByCode.get(muni.regCode);
  const parentParents: ParentRegionChip[] = [];
  if (prov && !isNcrDistrict(prov)) {
    parentParents.push({
      name: prov.name,
      tier: "province",
      lng: (prov.bbox[0] + prov.bbox[2]) / 2,
      lat: (prov.bbox[1] + prov.bbox[3]) / 2,
    });
  }
  if (reg) {
    parentParents.push({
      name: formatCleanRegionName(reg.name),
      tier: "region",
      lng: (reg.bbox[0] + reg.bbox[2]) / 2,
      lat: (reg.bbox[1] + reg.bbox[3]) / 2,
    });
  }

  const muniCenter: [number, number] = [
    (muni.bbox[0] + muni.bbox[2]) / 2,
    (muni.bbox[1] + muni.bbox[3]) / 2,
  ];

  const items: SubdivisionItem[] = [];
  const specialAreas: SubdivisionItem[] = [];
  const subMunGroups: DistrictSubdivisionGroup[] = [];
  const combinedFeatures =
    extraSubMunFeatures.length > 0
      ? [...bgyFc.features, ...extraSubMunFeatures]
      : bgyFc.features;

  for (const feat of combinedFeatures) {
    if (!isPolygonal(feat.geometry)) continue;
    const geoLevel = String(feat.properties?.geo_level ?? "").trim();
    const rawName = String(feat.properties?.adm4_en ?? "").trim();
    if (!rawName) continue;
    const code = String(feat.properties?.adm4_psgc ?? rawName);
    const bounds = computeBounds(feat.geometry, muniCenter[0], muniCenter[1]);
    const center: [number, number] = [
      (bounds[0][0] + bounds[1][0]) / 2,
      (bounds[0][1] + bounds[1][1]) / 2,
    ];

    if (geoLevel === "Bgy") {
      items.push({
        code,
        name: rawName,
        tier: "barangay",
        levelTag: "BRGY",
        center,
        bounds,
        geometry: feat.geometry,
        population: lookupBarangayPopulation(regBgyPops, code),
      });
    } else if (geoLevel === "SubMun") {
      subMunGroups.push({
        id: code,
        name: rawName,
        tag: "Admin Dist.",
        memberItems: [],
        center,
        bounds,
        geometry: feat.geometry,
      });
    } else {
      // Non-barangay special enclaves inside city boundaries (e.g., Manila North Cemetery, Tutuban Mall)
      const shortName = rawName.replace(/\s*\(Claimed by[^)]*\)\s*/i, "").trim() || rawName;
      specialAreas.push({
        code,
        name: shortName,
        tier: "place",
        levelTag: "AREA",
        center,
        bounds,
        geometry: feat.geometry,
        population: lookupBarangayPopulation(regBgyPops, code),
        isSpecialArea: true,
      });
    }
  }

  items.sort((a, b) => compareSubdivisionNames(a.name, b.name));
  subMunGroups.sort((a, b) => compareSubdivisionNames(a.name, b.name));

  // Assign Manila's barangays to their SubMun administrative district (exact 7-digit PSGC prefix first, then interior point fallback)
  if (subMunGroups.length >= 2) {
    const distByPrefix = new Map<string, DistrictSubdivisionGroup>();
    for (const dist of subMunGroups) {
      const paddedDist = dist.id.padStart(10, "0");
      if (paddedDist.endsWith("000")) {
        distByPrefix.set(paddedDist.slice(0, 7), dist);
      }
    }

    for (const bgy of items) {
      const prefixMatch = distByPrefix.get(bgy.code.padStart(10, "0").slice(0, 7));
      if (prefixMatch) {
        prefixMatch.memberItems.push(bgy);
        continue;
      }
      const pt = bgy.geometry ? computePolygonLabelPoint(bgy.geometry) : bgy.center;
      for (const dist of subMunGroups) {
        if (!dist.geometry) continue;
        if (
          pt[0] >= dist.bounds[0][0] &&
          pt[0] <= dist.bounds[1][0] &&
          pt[1] >= dist.bounds[0][1] &&
          pt[1] <= dist.bounds[1][1] &&
          isPointInGeometry(pt[0], pt[1], dist.geometry)
        ) {
          dist.memberItems.push(bgy);
          break;
        }
      }
    }
    for (const dist of subMunGroups) {
      dist.population = sumMemberPopulations(dist.memberItems);
    }
  }

  let cityDistrictGroups: DistrictSubdivisionGroup[] | undefined =
    subMunGroups.length >= 2 ? subMunGroups : undefined;
  let cityDistrictSchemeKind: DistrictSchemeKind | undefined =
    subMunGroups.length >= 2 ? "submun" : undefined;

  if (!cityDistrictGroups) {
    try {
      const distIdx = await loadDistrictsIndex(signal);
      const cityDistRec = distIdx.cities?.[muni.code];
      if (cityDistRec && cityDistRec.districts.length >= 2) {
        const bgyByCode = new Map(items.map((b) => [b.code, b]));
        const fallbackBounds = bboxToCenterAndBounds(muni.bbox).bounds;
        const built = cityDistRec.districts
          .map((d): DistrictSubdivisionGroup | null => {
            const memberItems = d.barangayCodes
              .map((c) => bgyByCode.get(c))
              .filter((x): x is SubdivisionItem => Boolean(x))
              .sort((a, b) => compareSubdivisionNames(a.name, b.name));
            if (memberItems.length === 0) return null;
            const { bounds, center } = combineItemBounds(memberItems, fallbackBounds);
            return {
              id: d.id,
              name: d.name,
              tag: d.tag,
              memberItems,
              center,
              bounds,
              population: sumMemberPopulations(memberItems),
            };
          })
          .filter((x): x is DistrictSubdivisionGroup => Boolean(x));

        if (built.length >= 2) {
          cityDistrictGroups = built;
          cityDistrictSchemeKind = cityDistRec.kind;
        }
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      // Non-fatal: continue with Barangays list
    }
  }

  const isCity = muni.level === "City" || /\bcity\b/i.test(muni.name);
  return {
    parentCode: muni.code,
    parentName: formatCleanMuniName(muni.name),
    parentTier: isCity ? "city" : "municipality",
    parentParents,
    parentPopulation:
      lookupSummaryPopulation(popSummary, isCity ? "city" : "municipality", muni.code) ??
      sumMemberPopulations(items),
    childLabel: "Barangays",
    items,
    specialAreas: specialAreas.length > 0 ? specialAreas : undefined,
    supportsDistricts: Boolean(cityDistrictGroups && cityDistrictGroups.length >= 2),
    districtSchemeKind: cityDistrictSchemeKind,
    districtGroups: cityDistrictGroups,
  };
}

/**
 * Load and color all child subdivision polygons (or grouped Districts) for the active
 * SubdivisionListResult so the map renders a pastel political subdivision atlas.
 */
export async function loadSubdivisionMapOverlay(
  list: SubdivisionListResult,
  viewMode: SubdivisionViewMode,
  signal?: AbortSignal
): Promise<{
  overlay: BuiltSubdivisionOverlay;
  polygonsByItemCode: Map<string, Polygon | MultiPolygon>;
}> {
  const polygonsByItemCode = new Map<string, Polygon | MultiPolygon>();
  const effectiveMode: SubdivisionViewMode =
    viewMode === "districts" && list.supportsDistricts ? "districts" : "standard";

  // 1. CITY / MUNICIPALITY -> Barangays, SubMun Districts (Manila), or Barangay-Grouped City Districts
  if (list.parentTier === "city" || list.parentTier === "municipality") {
    for (const item of list.items) {
      if (item.geometry) polygonsByItemCode.set(item.code, item.geometry);
    }

    if (
      effectiveMode === "districts" &&
      list.districtGroups &&
      list.districtGroups.length > 0
    ) {
      if (list.districtSchemeKind === "submun") {
        const units: SubdivisionPolygonUnit[] = [];
        for (const dist of list.districtGroups) {
          if (!dist.geometry) continue;
          units.push({
            code: dist.id,
            groupCode: dist.id,
            name: dist.name,
            groupName: dist.name,
            mapLabel: formatSubdivisionMapLabel(dist.name),
            tier: "barangay",
            geometry: dist.geometry,
            population: dist.population,
            groupPopulation: dist.population,
          });
        }
        return {
          overlay: buildSubdivisionOverlay(units, {
            isDistrictMode: true,
            dissolveInternalBorders: false,
          }),
          polygonsByItemCode,
        };
      }

      // Barangay-grouped City Districts (Cebu City, Davao City, Iloilo City, Quezon City, Makati, Taguig, etc.)
      const units: SubdivisionPolygonUnit[] = [];
      for (const dist of list.districtGroups) {
        for (const member of dist.memberItems) {
          const geom = member.geometry ?? polygonsByItemCode.get(member.code);
          if (!geom) continue;
          units.push({
            code: member.code,
            groupCode: dist.id,
            name: member.name,
            groupName: dist.name,
            mapLabel: dist.name,
            tier: "barangay",
            geometry: geom,
            population: member.population,
            groupPopulation: dist.population,
          });
        }
      }
      if (list.specialAreas) {
        for (const area of list.specialAreas) {
          if (!area.geometry) continue;
          units.push({
            code: area.code,
            groupCode: area.code,
            name: area.name,
            groupName: area.name,
            mapLabel: area.name,
            tier: "place",
            geometry: area.geometry,
            population: area.population,
            isSpecialArea: true,
          });
        }
      }
      return {
        overlay: buildSubdivisionOverlay(units, {
          isDistrictMode: true,
          dissolveInternalBorders: true,
        }),
        polygonsByItemCode,
      };
    }

    const units: SubdivisionPolygonUnit[] = [];
    for (const item of list.items) {
      if (!item.geometry) continue;
      units.push({
        code: item.code,
        groupCode: item.code,
        name: item.name,
        groupName: item.name,
        mapLabel: formatSubdivisionMapLabel(item.name),
        tier: item.tier,
        geometry: item.geometry,
        population: item.population,
        groupPopulation: item.population,
      });
    }
    if (list.specialAreas) {
      for (const area of list.specialAreas) {
        if (!area.geometry) continue;
        units.push({
          code: area.code,
          groupCode: area.code,
          name: area.name,
          groupName: area.name,
          mapLabel: area.name,
          tier: "place",
          geometry: area.geometry,
          population: area.population,
          isSpecialArea: true,
        });
      }
    }
    return {
      overlay: buildSubdivisionOverlay(units, { isDistrictMode: false }),
      polygonsByItemCode,
    };
  }

  // 2. PROVINCE -> Cities & Municipalities (standard) or Legislative/Board Districts (districts)
  if (list.parentTier === "province") {
    const provFc = await fetchPsgcGeojson(
      `provdists/medres/municities-provdist-${list.parentCode}.0.01.json`,
      `provdists/lowres/municities-provdist-${list.parentCode}.0.001.json`,
      signal
    );

    const itemByCode = new Map(list.items.map((item) => [item.code, item]));
    const districtByMuniCode = new Map<string, DistrictSubdivisionGroup>();
    if (effectiveMode === "districts" && list.districtGroups) {
      for (const group of list.districtGroups) {
        for (const member of group.memberItems) {
          districtByMuniCode.set(member.code, group);
        }
      }
    }

    const units: SubdivisionPolygonUnit[] = [];
    for (const feat of provFc.features) {
      if (!isPolygonal(feat.geometry)) continue;
      const code = String(feat.properties?.adm3_psgc ?? "");
      if (!code) continue;
      polygonsByItemCode.set(code, feat.geometry);

      const item = itemByCode.get(code);
      const rawName = String(feat.properties?.adm3_en ?? "").trim();
      const name = item?.name ?? formatCleanMuniName(rawName);
      const tier: PlaceTier =
        item?.tier ??
        (String(feat.properties?.geo_level ?? "") === "City" ? "city" : "municipality");

      if (effectiveMode === "districts") {
        const dist = districtByMuniCode.get(code);
        if (!dist) continue;
        units.push({
          code,
          groupCode: dist.id,
          name,
          groupName: dist.name,
          mapLabel: dist.name,
          tier,
          geometry: feat.geometry,
          population: item?.population,
          groupPopulation: dist.population,
        });
      } else {
        units.push({
          code,
          groupCode: code,
          name,
          groupName: name,
          mapLabel: formatSubdivisionMapLabel(name),
          tier,
          geometry: feat.geometry,
          population: item?.population,
          groupPopulation: item?.population,
        });
      }
    }

    return {
      overlay: buildSubdivisionOverlay(units, {
        isDistrictMode: effectiveMode === "districts",
      }),
      polygonsByItemCode,
    };
  }

  // 3. REGION -> Metro Manila (17 cities or 4 NCR Districts) or Regular Region (Provinces)
  if (list.parentTier === "region") {
    const isNcr = list.parentCode === "1300000000";
    if (isNcr && effectiveMode === "districts" && list.districtGroups) {
      const regFc = await fetchPsgcGeojson(
        `regions/medres/provdists-region-${list.parentCode}.0.01.json`,
        `regions/lowres/provdists-region-${list.parentCode}.0.001.json`,
        signal
      );
      const distById = new Map(list.districtGroups.map((d) => [d.id, d]));
      const units: SubdivisionPolygonUnit[] = [];
      for (const feat of regFc.features) {
        if (!isPolygonal(feat.geometry)) continue;
        const code = String(feat.properties?.adm2_psgc ?? "");
        const dist = distById.get(code);
        if (!dist) continue;
        polygonsByItemCode.set(code, feat.geometry);
        const labelInfo = NCR_DISTRICT_LABELS[code];
        units.push({
          code,
          groupCode: dist.id,
          name: dist.name,
          groupName: dist.name,
          mapLabel: labelInfo?.mapLabel ?? dist.name,
          tier: "region",
          geometry: feat.geometry,
          population: dist.population,
          groupPopulation: dist.population,
        });
      }
      return {
        overlay: buildSubdivisionOverlay(units, {
          isDistrictMode: true,
          dissolveInternalBorders: false,
        }),
        polygonsByItemCode,
      };
    }

    if (isNcr) {
      const ncrDistCodes = ["1303900000", "1307400000", "1307500000", "1307600000"];
      const fcs = await Promise.all(
        ncrDistCodes.map((distCode) =>
          fetchPsgcGeojson(
            `provdists/medres/municities-provdist-${distCode}.0.01.json`,
            `provdists/lowres/municities-provdist-${distCode}.0.001.json`,
            signal
          )
        )
      );
      const itemByCode = new Map(list.items.map((item) => [item.code, item]));
      const units: SubdivisionPolygonUnit[] = [];
      for (const fc of fcs) {
        for (const feat of fc.features) {
          if (!isPolygonal(feat.geometry)) continue;
          const code = String(feat.properties?.adm3_psgc ?? "");
          if (!code) continue;
          polygonsByItemCode.set(code, feat.geometry);
          const item = itemByCode.get(code);
          const rawName = String(feat.properties?.adm3_en ?? "").trim();
          const name = item?.name ?? formatCleanMuniName(rawName);
          const tier: PlaceTier =
            item?.tier ??
            (String(feat.properties?.geo_level ?? "") === "City" ? "city" : "municipality");
          units.push({
            code,
            groupCode: code,
            name,
            groupName: name,
            mapLabel: formatSubdivisionMapLabel(name),
            tier,
            geometry: feat.geometry,
            population: item?.population,
            groupPopulation: item?.population,
          });
        }
      }
      return {
        overlay: buildSubdivisionOverlay(units, { isDistrictMode: false }),
        polygonsByItemCode,
      };
    }

    const regFc = await fetchPsgcGeojson(
      `regions/medres/provdists-region-${list.parentCode}.0.01.json`,
      `regions/lowres/provdists-region-${list.parentCode}.0.001.json`,
      signal
    );
    const itemByCode = new Map(list.items.map((item) => [item.code, item]));
    const units: SubdivisionPolygonUnit[] = [];
    for (const feat of regFc.features) {
      if (!isPolygonal(feat.geometry)) continue;
      const code = String(feat.properties?.adm2_psgc ?? "");
      const item = itemByCode.get(code);
      if (!item) continue;
      polygonsByItemCode.set(code, feat.geometry);
      units.push({
        code,
        groupCode: code,
        name: item.name,
        groupName: item.name,
        mapLabel: formatSubdivisionMapLabel(item.name),
        tier: "province",
        geometry: feat.geometry,
        population: item.population,
        groupPopulation: item.population,
      });
    }
    return {
      overlay: buildSubdivisionOverlay(units, { isDistrictMode: false }),
      polygonsByItemCode,
    };
  }

  return {
    overlay: EMPTY_SUBDIVISION_OVERLAY,
    polygonsByItemCode,
  };
}

/**
 * Load all barangays encompassing a clicked District:
 * - For City Districts (Manila SubMun + 20 multi-district cities): returns the district's
 *   already-loaded barangay polygons & populations instantaneously.
 * - For Provincial / NCR Districts: fetches the official barangay polygons & PSA 2024
 *   populations for every constituent city/municipality in the district in parallel batches.
 */
export async function loadBarangaysForDistrict(
  group: DistrictSubdivisionGroup,
  list: SubdivisionListResult,
  signal?: AbortSignal
): Promise<{
  barangays: SubdivisionItem[];
  specialAreas: SubdivisionItem[];
}> {
  if (list.parentTier === "city" || list.parentTier === "municipality") {
    const specialAreas: SubdivisionItem[] = [];
    if (list.specialAreas && list.specialAreas.length > 0) {
      for (const area of list.specialAreas) {
        const pt = area.geometry ? computePolygonLabelPoint(area.geometry) : area.center;
        const inBounds =
          pt[0] >= group.bounds[0][0] &&
          pt[0] <= group.bounds[1][0] &&
          pt[1] >= group.bounds[0][1] &&
          pt[1] <= group.bounds[1][1];
        if (!inBounds) continue;
        if (!group.geometry || isPointInGeometry(pt[0], pt[1], group.geometry)) {
          specialAreas.push(area);
        }
      }
    }
    return {
      barangays: group.memberItems,
      specialAreas,
    };
  }

  // Province / NCR District -> fetch barangays for all constituent cities & municipalities
  const index = await loadPsgcIndex(signal);
  const muniEntryByCode = new Map(index.municities.map((m) => [m.code, m]));

  // Preload regional barangay populations (usually 1 region per province/NCR)
  const regCodes = Array.from(
    new Set(
      group.memberItems
        .map((m) => muniEntryByCode.get(m.code)?.regCode)
        .filter((rc): rc is string => Boolean(rc))
    )
  );
  const regPopEntries = await Promise.all(
    regCodes.map(async (rc) => {
      try {
        const map = await loadRegionBarangayPopulations(rc, signal);
        return [rc, map] as const;
      } catch (err) {
        if ((err as Error).name === "AbortError") throw err;
        return [rc, {} as RegionBarangayPopulationMap] as const;
      }
    })
  );
  const regPopByCode = new Map<string, RegionBarangayPopulationMap>(regPopEntries);

  // Use medres for very large provincial districts (> 8 LGUs) to keep download & rendering snappy
  const preferHires = group.memberItems.length <= 8;
  const barangays: SubdivisionItem[] = [];
  const specialAreas: SubdivisionItem[] = [];
  const seenCodes = new Set<string>();

  const BATCH_SIZE = 6;
  for (let i = 0; i < group.memberItems.length; i += BATCH_SIZE) {
    if (signal?.aborted) {
      const err = new Error("Aborted");
      err.name = "AbortError";
      throw err;
    }
    const batch = group.memberItems.slice(i, i + BATCH_SIZE);
    const fetched = await Promise.all(
      batch.map(async (muni) => {
        try {
          const fc = await fetchPsgcGeojson(
            `municities/medres/bgysubmuns-municity-${muni.code}.0.01.json`,
            `municities/lowres/bgysubmuns-municity-${muni.code}.0.001.json`,
            signal,
            { preferHires }
          );
          return { muni, fc };
        } catch (err) {
          if ((err as Error).name === "AbortError") throw err;
          return null;
        }
      })
    );

    for (const entry of fetched) {
      if (!entry) continue;
      const { muni, fc } = entry;
      const regCode = muniEntryByCode.get(muni.code)?.regCode;
      const regPops = regCode ? regPopByCode.get(regCode) : undefined;

      for (const feat of fc.features) {
        if (!isPolygonal(feat.geometry)) continue;
        const geoLevel = String(feat.properties?.geo_level ?? "").trim();
        if (geoLevel === "SubMun") continue;

        const rawName = String(feat.properties?.adm4_en ?? "").trim();
        if (!rawName) continue;
        const code = String(feat.properties?.adm4_psgc ?? `${muni.code}-${rawName}`);
        if (seenCodes.has(code)) continue;
        seenCodes.add(code);

        const bounds = computeBounds(feat.geometry, muni.center[0], muni.center[1]);
        const center: [number, number] = [
          (bounds[0][0] + bounds[1][0]) / 2,
          (bounds[0][1] + bounds[1][1]) / 2,
        ];

        if (geoLevel === "Bgy") {
          barangays.push({
            code,
            name: rawName,
            tier: "barangay",
            levelTag: "BRGY",
            center,
            bounds,
            geometry: feat.geometry,
            population: lookupBarangayPopulation(regPops, code),
            parentMuniCode: muni.code,
            parentMuniName: muni.name,
          });
        } else {
          const shortName =
            rawName.replace(/\s*\(Claimed by[^)]*\)\s*/i, "").trim() || rawName;
          specialAreas.push({
            code,
            name: shortName,
            tier: "place",
            levelTag: "AREA",
            center,
            bounds,
            geometry: feat.geometry,
            population: lookupBarangayPopulation(regPops, code),
            isSpecialArea: true,
            parentMuniCode: muni.code,
            parentMuniName: muni.name,
          });
        }
      }
    }
  }

  barangays.sort(
    (a, b) =>
      compareSubdivisionNames(a.name, b.name) ||
      compareSubdivisionNames(a.parentMuniName ?? "", b.parentMuniName ?? "")
  );

  return { barangays, specialAreas };
}

/**
 * Build a pastel subdivision map overlay showing all barangays encompassing a clicked District.
 */
export function buildDistrictBarangaysOverlay(
  group: DistrictSubdivisionGroup,
  barangays: ReadonlyArray<SubdivisionItem>,
  specialAreas: ReadonlyArray<SubdivisionItem> = []
): {
  overlay: BuiltSubdivisionOverlay;
  polygonsByItemCode: Map<string, Polygon | MultiPolygon>;
} {
  const polygonsByItemCode = new Map<string, Polygon | MultiPolygon>();
  const units: SubdivisionPolygonUnit[] = [];

  for (const bgy of barangays) {
    if (!bgy.geometry) continue;
    polygonsByItemCode.set(bgy.code, bgy.geometry);
    const parentLabel = bgy.parentMuniName
      ? `${bgy.parentMuniName} · ${group.name}`
      : group.name;
    units.push({
      code: bgy.code,
      groupCode: bgy.code,
      name: bgy.name,
      groupName: bgy.name,
      mapLabel: formatSubdivisionMapLabel(bgy.name),
      tier: "barangay",
      geometry: bgy.geometry,
      population: bgy.population,
      groupPopulation: bgy.population,
      parentLabel,
    });
  }

  for (const area of specialAreas) {
    if (!area.geometry) continue;
    polygonsByItemCode.set(area.code, area.geometry);
    units.push({
      code: area.code,
      groupCode: area.code,
      name: area.name,
      groupName: area.name,
      mapLabel: area.name,
      tier: "place",
      geometry: area.geometry,
      population: area.population,
      parentLabel: area.parentMuniName
        ? `${area.parentMuniName} · ${group.name}`
        : group.name,
      isSpecialArea: true,
    });
  }

  return {
    overlay: buildSubdivisionOverlay(units, { isDistrictMode: false }),
    polygonsByItemCode,
  };
}

/**
 * Build a combined ResolvedPlaceBoundary for a selected District group so the map
 * can highlight and zoom to the entire district cleanly.
 */
export function buildDistrictHighlightBoundary(
  group: DistrictSubdivisionGroup,
  list: SubdivisionListResult,
  polygonsByItemCode: Map<string, Polygon | MultiPolygon>
): ResolvedPlaceBoundary | null {
  let geometry: Polygon | MultiPolygon | null =
    group.geometry ?? polygonsByItemCode.get(group.id) ?? null;

  if (!geometry) {
    const polyCoords: Position[][][] = [];
    for (const member of group.memberItems) {
      const geom = member.geometry ?? polygonsByItemCode.get(member.code);
      if (!geom) continue;
      if (geom.type === "Polygon") {
        polyCoords.push(geom.coordinates);
      } else {
        for (const p of geom.coordinates) polyCoords.push(p);
      }
    }
    if (polyCoords.length === 0) return null;
    geometry =
      polyCoords.length === 1
        ? { type: "Polygon", coordinates: polyCoords[0] }
        : { type: "MultiPolygon", coordinates: polyCoords };
  }

  const parents: ParentRegionChip[] = [
    {
      name: list.parentName,
      tier: list.parentTier,
      lng: group.center[0],
      lat: group.center[1],
    },
    ...list.parentParents,
  ].slice(0, 3);

  return buildResolved({
    id: `psgc-dist-${group.id}`,
    psgcCode: group.id,
    name: `${list.parentName} · ${group.name}`,
    tier: list.parentTier,
    geometry,
    parents,
    fallbackLng: group.center[0],
    fallbackLat: group.center[1],
  });
}

/**
 * Synchronously build a highlighted ResolvedPlaceBoundary from a sidebar
 * barangay item whose geometry is already pre-loaded.
 */
export function buildBoundaryFromSubdivisionItem(
  item: SubdivisionItem,
  list: SubdivisionListResult
): ResolvedPlaceBoundary | null {
  if (!item.geometry) return null;

  const parents: ParentRegionChip[] = [];
  if (item.parentMuniName) {
    const isCity = /\bcity\b/i.test(item.parentMuniName);
    parents.push({
      name: item.parentMuniName,
      tier: isCity ? "city" : "municipality",
      lng: item.center[0],
      lat: item.center[1],
    });
  }
  parents.push({
    name: list.parentName,
    tier: list.parentTier,
    lng: item.center[0],
    lat: item.center[1],
  });
  parents.push(...list.parentParents);

  return buildResolved({
    id: `psgc-bgy-${item.code}`,
    psgcCode: item.code,
    name: item.name,
    tier: item.tier,
    geometry: item.geometry,
    parents: parents.slice(0, 3),
    fallbackLng: item.center[0],
    fallbackLat: item.center[1],
  });
}

export interface OfficialBarangayLabelProperties {
  code: string;
  name: string;
  muniCode: string;
  muniName: string;
  provName?: string;
  regName?: string;
}

export type OfficialBarangayLabelCollection = FeatureCollection<
  Point,
  OfficialBarangayLabelProperties
>;

export type OfficialBarangayBorderCollection = FeatureCollection<
  Polygon | MultiPolygon,
  { code: string; name: string }
>;

export const EMPTY_OFFICIAL_BARANGAY_LABELS: OfficialBarangayLabelCollection = {
  type: "FeatureCollection",
  features: [],
};

export const EMPTY_OFFICIAL_BARANGAY_BORDERS: OfficialBarangayBorderCollection = {
  type: "FeatureCollection",
  features: [],
};

export interface ViewportBoundsBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

const MAX_BARANGAY_BOUNDARY_CACHE = 400;
const officialBarangayBoundaryCache = new Map<string, ResolvedPlaceBoundary>();

function cacheOfficialBarangayBoundary(code: string, boundary: ResolvedPlaceBoundary): void {
  if (officialBarangayBoundaryCache.has(code)) {
    officialBarangayBoundaryCache.delete(code);
  } else if (officialBarangayBoundaryCache.size >= MAX_BARANGAY_BOUNDARY_CACHE) {
    const oldest = officialBarangayBoundaryCache.keys().next().value;
    if (oldest !== undefined) officialBarangayBoundaryCache.delete(oldest);
  }
  officialBarangayBoundaryCache.set(code, boundary);
}

export function getOfficialBarangayBoundaryByCode(
  code: string
): ResolvedPlaceBoundary | null {
  return officialBarangayBoundaryCache.get(code) ?? null;
}

function ringSignedArea(ring: Position[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(area) * 0.5;
}

/**
 * Compute an interior visual label anchor for a barangay polygon.
 * Uses the largest outer ring's bbox center if inside, otherwise searches
 * a lightweight 5x5 interior grid so concave barangays still get an interior label.
 */
export function computePolygonLabelPoint(
  geometry: Polygon | MultiPolygon
): [number, number] {
  const outerRings: Position[][] =
    geometry.type === "Polygon"
      ? [geometry.coordinates[0]]
      : geometry.coordinates.map((poly) => poly[0]);

  let largestRing = outerRings[0] ?? [];
  let largestArea = -1;
  for (const ring of outerRings) {
    if (!ring || ring.length < 3) continue;
    const area = ringSignedArea(ring);
    if (area > largestArea) {
      largestArea = area;
      largestRing = ring;
    }
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let sumLng = 0;
  let sumLat = 0;
  let count = 0;

  for (const pt of largestRing) {
    const lng = pt[0];
    const lat = pt[1];
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    sumLng += lng;
    sumLat += lat;
    count++;
  }

  if (!Number.isFinite(minLng) || count === 0) {
    return [122.5, 12.8];
  }

  const cx = (minLng + maxLng) / 2;
  const cy = (minLat + maxLat) / 2;
  if (isPointInGeometry(cx, cy, geometry)) {
    return [cx, cy];
  }

  // Concave polygon: sample a 5x5 grid inside the largest ring's bbox and pick the interior
  // point closest to the bbox center.
  let bestPt: [number, number] | null = null;
  let bestDistSq = Infinity;
  for (let row = 1; row <= 5; row++) {
    const lat = minLat + ((maxLat - minLat) * row) / 6;
    for (let col = 1; col <= 5; col++) {
      const lng = minLng + ((maxLng - minLng) * col) / 6;
      if (!isPointInGeometry(lng, lat, geometry)) continue;
      const dx = lng - cx;
      const dy = lat - cy;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestPt = [lng, lat];
      }
    }
  }

  if (bestPt) return bestPt;
  return [sumLng / count, sumLat / count];
}

function boxesIntersect(
  a: [number, number, number, number], // [west, south, east, north]
  b: ViewportBoundsBox
): boolean {
  return a[0] <= b.east && a[2] >= b.west && a[1] <= b.north && a[3] >= b.south;
}

export function findMunisIntersectingBounds(
  index: PsgcIndex,
  bounds: ViewportBoundsBox,
  maxCount = 6
): PsgcMuniCityEntry[] {
  const centerLng = (bounds.west + bounds.east) / 2;
  const centerLat = (bounds.south + bounds.north) / 2;

  return index.municities
    .filter((m) => boxesIntersect(m.bbox, bounds))
    .map((m) => {
      const mx = (m.bbox[0] + m.bbox[2]) / 2;
      const my = (m.bbox[1] + m.bbox[3]) / 2;
      return {
        m,
        dist: haversineDistanceKm(centerLng, centerLat, mx, my),
      };
    })
    .sort((a, b) => a.dist - b.dist)
    .slice(0, maxCount)
    .map((x) => x.m);
}

/**
 * Load ONLY official 2026 PSA PSGC barangays (`geo_level === "Bgy"`) intersecting
 * the current map viewport. Used when "Barangays Only" mode is enabled so residential
 * subdivisions, puroks, and sitios from OSM never pollute the map.
 */
export async function loadOfficialBarangaysInBounds(
  bounds: ViewportBoundsBox,
  signal?: AbortSignal
): Promise<{
  labels: OfficialBarangayLabelCollection;
  borders: OfficialBarangayBorderCollection;
}> {
  const index = await loadPsgcIndex(signal);
  const munis = findMunisIntersectingBounds(index, bounds, 6);
  if (munis.length === 0) {
    return {
      labels: EMPTY_OFFICIAL_BARANGAY_LABELS,
      borders: EMPTY_OFFICIAL_BARANGAY_BORDERS,
    };
  }

  const regionByCode = new Map(index.regions.map((r) => [r.code, r]));
  const provByCode = new Map(index.provdists.map((p) => [p.code, p]));

  // Slight padding around viewport so labels don't pop awkwardly right at screen edge
  const lngPad = Math.max(0.008, (bounds.east - bounds.west) * 0.15);
  const latPad = Math.max(0.008, (bounds.north - bounds.south) * 0.15);
  const paddedBounds: ViewportBoundsBox = {
    west: bounds.west - lngPad,
    south: bounds.south - latPad,
    east: bounds.east + lngPad,
    north: bounds.north + latPad,
  };

  const fetched = await Promise.all(
    munis.map(async (muni) => {
      try {
        const fc = await fetchPsgcGeojson(
          `municities/medres/bgysubmuns-municity-${muni.code}.0.01.json`,
          `municities/lowres/bgysubmuns-municity-${muni.code}.0.001.json`,
          signal
        );
        return { muni, fc };
      } catch (err) {
        if ((err as Error).name === "AbortError") throw err;
        return null;
      }
    })
  );

  const labelFeatures: Feature<Point, OfficialBarangayLabelProperties>[] = [];
  const borderFeatures: Feature<Polygon | MultiPolygon, { code: string; name: string }>[] =
    [];
  const seenCodes = new Set<string>();

  for (const item of fetched) {
    if (!item) continue;
    const { muni, fc } = item;
    const prov = provByCode.get(muni.provCode);
    const reg = regionByCode.get(muni.regCode);
    const cleanMuniName = formatCleanMuniName(muni.name);
    const muniTier: PlaceTier =
      muni.level === "City" || /\bcity\b/i.test(muni.name) ? "city" : "municipality";
    const provName = prov && !isNcrDistrict(prov) ? prov.name : undefined;
    const regName = reg ? formatCleanRegionName(reg.name) : undefined;

    const parents: ParentRegionChip[] = [
      {
        name: cleanMuniName,
        tier: muniTier,
        lng: (muni.bbox[0] + muni.bbox[2]) / 2,
        lat: (muni.bbox[1] + muni.bbox[3]) / 2,
      },
    ];
    if (prov && provName) {
      parents.push({
        name: provName,
        tier: "province",
        lng: (prov.bbox[0] + prov.bbox[2]) / 2,
        lat: (prov.bbox[1] + prov.bbox[3]) / 2,
      });
    }
    if (reg && regName) {
      parents.push({
        name: regName,
        tier: "region",
        lng: (reg.bbox[0] + reg.bbox[2]) / 2,
        lat: (reg.bbox[1] + reg.bbox[3]) / 2,
      });
    }

    for (const feat of fc.features) {
      if (!isPolygonal(feat.geometry)) continue;
      // Strictly include ONLY official PSA barangays — never SubMun districts or non-Bgy entries
      if (String(feat.properties?.geo_level ?? "") !== "Bgy") continue;

      const rawName = String(feat.properties?.adm4_en ?? "").trim();
      if (!rawName) continue;

      const code = String(feat.properties?.adm4_psgc ?? `${muni.code}-${rawName}`);
      if (seenCodes.has(code)) continue;

      const b = computeBounds(
        feat.geometry,
        (muni.bbox[0] + muni.bbox[2]) / 2,
        (muni.bbox[1] + muni.bbox[3]) / 2
      );
      if (!boxesIntersect([b[0][0], b[0][1], b[1][0], b[1][1]], paddedBounds)) {
        continue;
      }

      seenCodes.add(code);
      const labelPt = computePolygonLabelPoint(feat.geometry);

      const resolved = buildResolved({
        id: `psgc-bgy-${code}`,
        psgcCode: code,
        name: rawName,
        tier: "barangay",
        geometry: feat.geometry,
        parents: parents.slice(0, 3),
        fallbackLng: labelPt[0],
        fallbackLat: labelPt[1],
      });
      cacheOfficialBarangayBoundary(code, resolved);

      labelFeatures.push({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: labelPt,
        },
        properties: {
          code,
          name: rawName,
          muniCode: muni.code,
          muniName: cleanMuniName,
          provName,
          regName,
        },
      });

      borderFeatures.push({
        type: "Feature",
        geometry: feat.geometry,
        properties: {
          code,
          name: rawName,
        },
      });
    }
  }

  return {
    labels: {
      type: "FeatureCollection",
      features: labelFeatures,
    },
    borders: {
      type: "FeatureCollection",
      features: borderFeatures,
    },
  };
}

/**
 * Find the official 2026 PSA PSGC barangay containing an exact [lng, lat] point
 * (used for live GPS "Where am I?" barangay identification).
 */
export async function findOfficialBarangayAtPoint(
  lng: number,
  lat: number,
  signal?: AbortSignal
): Promise<ResolvedPlaceBoundary | null> {
  const index = await loadPsgcIndex(signal);
  const candidates = index.municities
    .map((m) => ({
      m,
      edgeKm: distancePointToBboxKm(lng, lat, toSouthNorthWestEast(m.bbox)),
    }))
    .filter((x) => x.edgeKm <= 2)
    .sort((a, b) => a.edgeKm - b.edgeKm)
    .slice(0, 4);

  if (candidates.length === 0) return null;

  const regionByCode = new Map(index.regions.map((r) => [r.code, r]));
  const provByCode = new Map(index.provdists.map((p) => [p.code, p]));

  for (const { m } of candidates) {
    let bgyFc: PsgcCollection;
    try {
      bgyFc = await fetchPsgcGeojson(
        `municities/medres/bgysubmuns-municity-${m.code}.0.01.json`,
        `municities/lowres/bgysubmuns-municity-${m.code}.0.001.json`,
        signal
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      continue;
    }

    for (const feat of bgyFc.features) {
      if (!isPolygonal(feat.geometry)) continue;
      if (String(feat.properties?.geo_level ?? "") !== "Bgy") continue;
      if (!isPointInGeometry(lng, lat, feat.geometry)) continue;

      const rawName = String(feat.properties?.adm4_en ?? "").trim();
      if (!rawName) continue;
      const code = String(feat.properties?.adm4_psgc ?? rawName);
      const prov = provByCode.get(m.provCode);
      const reg = regionByCode.get(m.regCode);
      const cleanMuniName = formatCleanMuniName(m.name);
      const muniTier: PlaceTier =
        m.level === "City" || /\bcity\b/i.test(m.name) ? "city" : "municipality";

      const parents: ParentRegionChip[] = [
        {
          name: cleanMuniName,
          tier: muniTier,
          lng: (m.bbox[0] + m.bbox[2]) / 2,
          lat: (m.bbox[1] + m.bbox[3]) / 2,
        },
      ];
      if (prov && !isNcrDistrict(prov)) {
        parents.push({
          name: prov.name,
          tier: "province",
          lng: (prov.bbox[0] + prov.bbox[2]) / 2,
          lat: (prov.bbox[1] + prov.bbox[3]) / 2,
        });
      }
      if (reg) {
        parents.push({
          name: formatCleanRegionName(reg.name),
          tier: "region",
          lng: (reg.bbox[0] + reg.bbox[2]) / 2,
          lat: (reg.bbox[1] + reg.bbox[3]) / 2,
        });
      }

      const resolved = buildResolved({
        id: `psgc-bgy-${code}`,
        psgcCode: code,
        name: rawName,
        tier: "barangay",
        geometry: feat.geometry,
        parents: parents.slice(0, 3),
        fallbackLng: lng,
        fallbackLat: lat,
      });
      cacheOfficialBarangayBoundary(code, resolved);
      return resolved;
    }
  }

  return null;
}

export interface OfficialCityLabelProperties {
  code: string;
  name: string;
  officialName: string;
  provName: string;
  regionName: string;
  tier: "city";
  class: "city";
}

export type OfficialCityLabelCollection = FeatureCollection<
  Point,
  OfficialCityLabelProperties
>;

export const EMPTY_OFFICIAL_CITY_LABELS: OfficialCityLabelCollection = {
  type: "FeatureCollection",
  features: [],
};

/**
 * Formats official PSGC city names into crisp map labels
 * (e.g. "City of Panabo" -> "Panabo City", "City of Manila" -> "Manila").
 */
export function formatOfficialCityLabel(rawName: string): string {
  const trimmed = rawName.trim();
  if (/^City of Manila$/i.test(trimmed)) return "Manila";
  if (/^City of /i.test(trimmed)) {
    const rest = trimmed.slice(8).trim();
    return /\bCity$/i.test(rest) ? rest : `${rest} City`;
  }
  return trimmed;
}

/**
 * Builds a GeoJSON Point collection of all official PSA PSGC cities (`level === "City"`)
 * directly from the local PSGC index.
 */
export function buildOfficialCityLabelsFromIndex(
  index: PsgcIndex
): OfficialCityLabelCollection {
  const provByCode = new Map(index.provdists.map((p) => [p.code, p]));
  const regByCode = new Map(index.regions.map((r) => [r.code, r]));

  const features: Feature<Point, OfficialCityLabelProperties>[] = [];
  for (const m of index.municities) {
    if (m.level !== "City") continue;
    const [w, s, e, n] = m.bbox;
    if (!Number.isFinite(w) || !Number.isFinite(s) || !Number.isFinite(e) || !Number.isFinite(n)) {
      continue;
    }
    const prov = provByCode.get(m.provCode);
    const reg = regByCode.get(m.regCode);
    const provName = prov && !isNcrDistrict(prov) ? prov.name : "Metro Manila";
    const regionName = reg ? formatCleanRegionName(reg.name) : "";

    features.push({
      type: "Feature",
      properties: {
        code: m.code,
        name: formatOfficialCityLabel(m.name),
        officialName: m.name,
        provName,
        regionName,
        tier: "city",
        class: "city",
      },
      geometry: {
        type: "Point",
        coordinates: [(w + e) / 2, (s + n) / 2],
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

let cachedOfficialCityLabels: OfficialCityLabelCollection | null = null;

export async function loadOfficialCityLabels(
  signal?: AbortSignal
): Promise<OfficialCityLabelCollection> {
  if (cachedOfficialCityLabels) return cachedOfficialCityLabels;
  const index = await loadPsgcIndex(signal);
  cachedOfficialCityLabels = buildOfficialCityLabelsFromIndex(index);
  return cachedOfficialCityLabels;
}


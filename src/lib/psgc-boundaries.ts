import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import type {
  ClickedPlaceTarget,
  ParentRegionChip,
  PlaceTier,
  ResolvedPlaceBoundary,
} from "./place-boundaries";
import { distancePointToBboxKm, haversineDistanceKm } from "./place-boundaries";

const PSGC_GEOJSON_BASE =
  "https://raw.githubusercontent.com/faeldon/philippines-json-maps/master/latest/geojson";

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

async function fetchPsgcGeojson(
  primaryRelPath: string,
  fallbackRelPath?: string,
  signal?: AbortSignal
): Promise<PsgcCollection> {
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
  levelTag: string; // "PROV" | "CITY" | "MUN" | "BRGY"
  center: [number, number]; // [lng, lat]
  bounds: [[number, number], [number, number]];
  geometry?: Polygon | MultiPolygon;
}

export interface SubdivisionListResult {
  parentCode: string;
  parentName: string;
  parentTier: PlaceTier;
  parentParents: ParentRegionChip[];
  childLabel: string; // e.g. "Provinces" | "Cities & Municipalities" | "Barangays"
  items: SubdivisionItem[];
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
  if (target.tier === "island") return null;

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

  // 2. PROVINCE
  if (target.tier === "province") {
    let bestProv: PsgcProvDistEntry | null = null;
    let bestScore = -Infinity;

    for (const p of index.provdists) {
      if (isNcrDistrict(p)) continue;
      const strength = nameMatchStrength(p.name, target.name);
      if (strength === 0) continue;

      const edgeKm = distancePointToBboxKm(
        target.lng,
        target.lat,
        toSouthNorthWestEast(p.bbox)
      );
      if (edgeKm > 80) continue;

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
  let enclosingBarangay: {
    feat: PsgcFeature;
    muni: PsgcMuniCityEntry;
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
      const containsPt = isPointInGeometry(target.lng, target.lat, feat.geometry);
      const strength = nameMatchStrength(rawName, target.name);

      if (containsPt && geoLevel === "Bgy" && !enclosingBarangay) {
        enclosingBarangay = { feat, muni: m };
      }

      if (strength > 0) {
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
    }

    // Short-circuit immediately on an exact enclosing name match!
    if (bestNameMatch && bestNameMatch.score >= 440) {
      break;
    }
  }

  const winner = bestNameMatch
    ? { feat: bestNameMatch.feat, muni: bestNameMatch.muni }
    : enclosingBarangay;

  if (!winner) return null;

  const { feat, muni } = winner;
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

/**
 * Load child administrative subdivisions for a selected Region, Province, City,
 * or Municipality so users can browse and click through them in the left sidebar:
 * - Region (NCR/Metro Manila) -> all 17 Cities & Municipalities
 * - Region (other) -> all Provinces
 * - Province -> all Cities & Municipalities
 * - City / Municipality -> all official Barangays (with pre-loaded exact polygons)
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

  // REGION -> Provinces (or directly Cities & Municipalities for Metro Manila / NCR)
  if (boundary.tier === "region") {
    const reg = findPsgcRegionForBoundary(index, boundary);
    if (!reg) return null;

    const isNcr = reg.code === "1300000000" || /national capital/i.test(reg.name);
    if (isNcr) {
      const ncrMunis = index.municities
        .filter((m) => m.regCode === reg.code)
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
          };
        })
        .sort((a, b) => compareSubdivisionNames(a.name, b.name));

      return {
        parentCode: reg.code,
        parentName: "Metro Manila",
        parentTier: "region",
        parentParents: [],
        childLabel: "Cities & Municipalities",
        items: ncrMunis,
      };
    }

    const provs = index.provdists
      .filter((p) => p.regCode === reg.code && !isNcrDistrict(p))
      .map((p): SubdivisionItem => {
        const { center, bounds } = bboxToCenterAndBounds(p.bbox);
        return {
          code: p.code,
          name: p.name,
          tier: "province",
          levelTag: "PROV",
          center,
          bounds,
        };
      })
      .sort((a, b) => compareSubdivisionNames(a.name, b.name));

    return {
      parentCode: reg.code,
      parentName: formatCleanRegionName(reg.name),
      parentTier: "region",
      parentParents: [],
      childLabel: "Provinces",
      items: provs,
    };
  }

  // PROVINCE -> Cities & Municipalities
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
        };
      })
      .sort((a, b) => compareSubdivisionNames(a.name, b.name));

    return {
      parentCode: prov.code,
      parentName: prov.name,
      parentTier: "province",
      parentParents,
      childLabel: "Cities & Municipalities",
      items: munis,
    };
  }

  // CITY / MUNICIPALITY -> Official Barangays (with pre-loaded exact geometries)
  const muni = findPsgcMuniCityForBoundary(index, boundary);
  if (!muni) return null;

  const bgyFc = await fetchPsgcGeojson(
    `municities/medres/bgysubmuns-municity-${muni.code}.0.01.json`,
    `municities/lowres/bgysubmuns-municity-${muni.code}.0.001.json`,
    signal
  );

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
  for (const feat of bgyFc.features) {
    if (!isPolygonal(feat.geometry)) continue;
    const geoLevel = String(feat.properties?.geo_level ?? "");
    if (geoLevel !== "Bgy") continue;
    const rawName = String(feat.properties?.adm4_en ?? "").trim();
    if (!rawName) continue;
    const code = String(feat.properties?.adm4_psgc ?? rawName);
    const bounds = computeBounds(feat.geometry, muniCenter[0], muniCenter[1]);
    const center: [number, number] = [
      (bounds[0][0] + bounds[1][0]) / 2,
      (bounds[0][1] + bounds[1][1]) / 2,
    ];
    items.push({
      code,
      name: rawName,
      tier: "barangay",
      levelTag: "BRGY",
      center,
      bounds,
      geometry: feat.geometry,
    });
  }

  items.sort((a, b) => compareSubdivisionNames(a.name, b.name));

  const isCity = muni.level === "City" || /\bcity\b/i.test(muni.name);
  return {
    parentCode: muni.code,
    parentName: formatCleanMuniName(muni.name),
    parentTier: isCity ? "city" : "municipality",
    parentParents,
    childLabel: "Barangays",
    items,
  };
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

  const parents: ParentRegionChip[] = [
    {
      name: list.parentName,
      tier: list.parentTier,
      lng: item.center[0],
      lat: item.center[1],
    },
    ...list.parentParents,
  ].slice(0, 3);

  return buildResolved({
    id: `psgc-bgy-${item.code}`,
    psgcCode: item.code,
    name: item.name,
    tier: item.tier,
    geometry: item.geometry,
    parents,
    fallbackLng: item.center[0],
    fallbackLat: item.center[1],
  });
}

export interface PopulationSummaryData {
  censusYear: number;
  censusDate: string;
  source: string;
  regions: Record<string, number>;
  provdists: Record<string, number>;
  municities: Record<string, number>;
}

export type RegionBarangayPopulationMap = Record<string, number>;

const FETCH_TIMEOUT_MS = 10_000;
const popNumberFormat = new Intl.NumberFormat("en-US");

let cachedSummary: PopulationSummaryData | null = null;
let inflightSummary: Promise<PopulationSummaryData> | null = null;
const cachedRegionBarangays = new Map<string, RegionBarangayPopulationMap>();
const inflightRegionBarangays = new Map<string, Promise<RegionBarangayPopulationMap>>();

export function normalizePopulationCode(
  code: string | number | null | undefined
): string {
  if (code === null || code === undefined) return "";
  const cleaned = String(code).trim().replace(/^0+/, "");
  return cleaned || "0";
}

export function formatPopulation(pop: number | null | undefined): string {
  if (typeof pop !== "number" || !Number.isFinite(pop) || pop < 0) return "";
  return popNumberFormat.format(Math.round(pop));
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
      throw new Error(`Population fetch failed (${res.status}) for ${url}`);
    }
    return (await res.json()) as T;
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener("abort", onParentAbort);
  }
}

export async function loadPopulationSummary(
  signal?: AbortSignal
): Promise<PopulationSummaryData> {
  if (cachedSummary) return cachedSummary;
  if (inflightSummary) return inflightSummary;

  inflightSummary = fetchJsonWithTimeout<PopulationSummaryData>(
    "/data/ph-population-summary.json",
    signal
  )
    .then((data) => {
      if (!data || !data.municities || !data.provdists || !data.regions) {
        throw new Error("Invalid population summary payload");
      }
      cachedSummary = data;
      return data;
    })
    .finally(() => {
      inflightSummary = null;
    });

  return inflightSummary;
}

export function getCachedPopulationSummary(): PopulationSummaryData | null {
  return cachedSummary;
}

export function setPopulationSummaryForTesting(
  data: PopulationSummaryData | null
): void {
  cachedSummary = data;
}

export async function loadRegionBarangayPopulations(
  regCode: string,
  signal?: AbortSignal
): Promise<RegionBarangayPopulationMap> {
  const normReg = normalizePopulationCode(regCode);
  if (!normReg) return {};

  const hit = cachedRegionBarangays.get(normReg);
  if (hit) return hit;

  const inflight = inflightRegionBarangays.get(normReg);
  if (inflight) return inflight;

  const promise = fetchJsonWithTimeout<RegionBarangayPopulationMap>(
    `/data/population/reg-${normReg}.json`,
    signal
  )
    .then((data) => {
      cachedRegionBarangays.set(normReg, data);
      return data;
    })
    .finally(() => {
      inflightRegionBarangays.delete(normReg);
    });

  inflightRegionBarangays.set(normReg, promise);
  return promise;
}

export function getCachedRegionBarangayPopulations(
  regCode: string
): RegionBarangayPopulationMap | null {
  return cachedRegionBarangays.get(normalizePopulationCode(regCode)) ?? null;
}

export function setRegionBarangayPopulationsForTesting(
  regCode: string,
  data: RegionBarangayPopulationMap | null
): void {
  const normReg = normalizePopulationCode(regCode);
  if (!data) {
    cachedRegionBarangays.delete(normReg);
  } else {
    cachedRegionBarangays.set(normReg, data);
  }
}

export function lookupSummaryPopulation(
  summary: PopulationSummaryData | null | undefined,
  tier: "region" | "province" | "city" | "municipality",
  code: string | undefined
): number | null {
  if (!summary || !code) return null;
  const norm = normalizePopulationCode(code);
  if (!norm) return null;

  const bucket =
    tier === "region"
      ? summary.regions
      : tier === "province"
      ? summary.provdists
      : summary.municities;

  if (!bucket) return null;
  const value = bucket[norm];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function lookupBarangayPopulation(
  regMap: RegionBarangayPopulationMap | null | undefined,
  code: string | undefined
): number | null {
  if (!regMap || !code) return null;
  const norm = normalizePopulationCode(code);
  if (!norm) return null;
  const value = regMap[norm];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function sumMemberPopulations(
  items: ReadonlyArray<{ population?: number | null }>
): number | null {
  let total = 0;
  let count = 0;
  for (const item of items) {
    if (typeof item.population === "number" && Number.isFinite(item.population)) {
      total += item.population;
      count++;
    }
  }
  return count > 0 ? total : null;
}

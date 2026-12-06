export type PagasaRainfallTier = "none" | "yellow" | "orange" | "red";

export interface PagasaRainfallAdvisory {
  tier: PagasaRainfallTier;
  label: string;
  shortLabel: string;
  rangeLabel: string;
  color: string;
  guidance: string;
}

export interface WeatherSnapshot {
  lat: number;
  lng: number;
  modelElevationMeters: number;
  observedAt: string;
  fetchedAtMs: number;
  temperatureC: number;
  relativeHumidity: number;
  apparentTemperatureC: number;
  windSpeedKmh: number;
  uvIndex: number;
  precipitationMmHr: number;
  rainMmHr: number;
  rainfallPast24hMm: number;
  rainfallNext24hMm: number;
  rainfallAdvisory: PagasaRainfallAdvisory;
}

interface OpenMeteoForecastPayload {
  latitude?: number;
  longitude?: number;
  elevation?: number;
  current?: {
    time?: string;
    temperature_2m?: number | null;
    relative_humidity_2m?: number | null;
    apparent_temperature?: number | null;
    precipitation?: number | null;
    rain?: number | null;
    wind_speed_10m?: number | null;
    uv_index?: number | null;
  };
  hourly?: {
    time?: string[];
    precipitation?: Array<number | null>;
    uv_index?: Array<number | null>;
  };
}

interface CacheEntry {
  snapshot: WeatherSnapshot;
  expiresAtMs: number;
}

interface InflightWeatherEntry {
  promise: Promise<WeatherSnapshot>;
  controller: AbortController;
  waiters: number;
}

const OPEN_METEO_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
const WEATHER_FETCH_TIMEOUT_MS = 10_000;
const MAX_WEATHER_CACHE_ENTRIES = 64;
const CACHE_GRID_STEPS_PER_DEG = 40; // 0.025 deg ≈ 2.7 km

const weatherCache = new Map<string, CacheEntry>();
const inflightWeather = new Map<string, InflightWeatherEntry>();

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function createAbortError(): Error {
  const err = new Error("Weather request aborted");
  err.name = "AbortError";
  return err;
}

/**
 * Round coordinates to a ~2.7 km grid key for polite 10-minute Open-Meteo caching.
 */
export function buildWeatherCacheKey(lat: number, lng: number): string {
  const rLat = Math.round(lat * CACHE_GRID_STEPS_PER_DEG) / CACHE_GRID_STEPS_PER_DEG;
  const rLng = Math.round(lng * CACHE_GRID_STEPS_PER_DEG) / CACHE_GRID_STEPS_PER_DEG;
  return `${rLat.toFixed(3)},${rLng.toFixed(3)}`;
}

/**
 * Map instantaneous rainfall rate (mm/hr) to official PAGASA Rainfall Advisory tiers:
 * - < 7.5 mm/hr: None / Light
 * - 7.5 – < 15 mm/hr: Yellow Advisory (flooding possible in low-lying areas)
 * - 15 – < 30 mm/hr: Orange Advisory (flooding threatening)
 * - >= 30 mm/hr: Red Advisory (serious flooding expected)
 */
export function classifyPagasaRainfall(mmPerHour: number): PagasaRainfallAdvisory {
  const rate = Number.isFinite(mmPerHour) ? Math.max(0, mmPerHour) : 0;

  if (rate >= 30) {
    return {
      tier: "red",
      label: "Red Advisory",
      shortLabel: "Red",
      rangeLabel: "≥ 30 mm/hr",
      color: "#df4f3a",
      guidance: "Torrential rain — serious flooding expected in low-lying basins",
    };
  }
  if (rate >= 15) {
    return {
      tier: "orange",
      label: "Orange Advisory",
      shortLabel: "Orange",
      rangeLabel: "15–30 mm/hr",
      color: "#e5823c",
      guidance: "Intense rain — flooding is threatening in low-lying areas",
    };
  }
  if (rate >= 7.5) {
    return {
      tier: "yellow",
      label: "Yellow Advisory",
      shortLabel: "Yellow",
      rangeLabel: "7.5–15 mm/hr",
      color: "#e2b659",
      guidance: "Heavy rain — flooding possible in low-lying areas",
    };
  }
  return {
    tier: "none",
    label: "None / Light",
    shortLabel: rate > 0.1 ? "Light rain" : "Dry",
    rangeLabel: "< 7.5 mm/hr",
    color: "#8e887d",
    guidance: rate > 0.1 ? "Light rain — below PAGASA advisory threshold" : "No active rain",
  };
}

function parseLocalIsoHourMs(iso: string): number | null {
  // Open-Meteo returns local Asia/Manila timestamps like "2026-12-06T13:45"
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10) - 1;
  const day = Number.parseInt(match[3], 10);
  const hour = Number.parseInt(match[4], 10);
  const minute = Number.parseInt(match[5], 10);
  return Date.UTC(year, month, day, hour, minute);
}

/**
 * Format Open-Meteo's local Asia/Manila observation timestamp (e.g. "2026-12-06T15:00")
 * into a concise 12-hour Philippine time label ("3:00 PM PHT").
 */
export function formatWeatherObservedTime(observedAt: string): string | null {
  const match = /T(\d{2}):(\d{2})/.exec(observedAt);
  if (!match) return null;
  const hour24 = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  if (
    !Number.isFinite(hour24) ||
    !Number.isFinite(minute) ||
    hour24 < 0 ||
    hour24 > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${period} PHT`;
}

/**
 * Parse Open-Meteo forecast JSON into a normalized WeatherSnapshot,
 * computing past-24h cumulative rainfall and next-24h forecast total
 * relative to current.time.
 */
export function parseOpenMeteoForecastResponse(
  raw: OpenMeteoForecastPayload,
  fallbackLat: number,
  fallbackLng: number,
  nowMs = Date.now()
): WeatherSnapshot {
  const cur = raw.current ?? {};
  const observedAt = typeof cur.time === "string" ? cur.time : "";
  const currentMs = observedAt ? parseLocalIsoHourMs(observedAt) : null;

  const times = Array.isArray(raw.hourly?.time) ? raw.hourly!.time! : [];
  const hourlyPrecip = Array.isArray(raw.hourly?.precipitation)
    ? raw.hourly!.precipitation!
    : [];
  const hourlyUv = Array.isArray(raw.hourly?.uv_index) ? raw.hourly!.uv_index! : [];

  let past24h = 0;
  let next24h = 0;
  let nearestHourUv: number | null = null;
  let bestUvDeltaMs = Infinity;

  if (times.length > 0 && currentMs !== null) {
    const windowMs = 24 * 60 * 60 * 1000;
    for (let i = 0; i < times.length; i++) {
      const tMs = parseLocalIsoHourMs(times[i]);
      if (tMs === null) continue;
      const precip = Math.max(0, finiteOr(hourlyPrecip[i], 0));
      const delta = tMs - currentMs;

      if (delta <= 0 && delta > -windowMs) {
        past24h += precip;
      } else if (delta > 0 && delta <= windowMs) {
        next24h += precip;
      }

      const absDelta = Math.abs(delta);
      const uvCandidate = hourlyUv[i];
      if (
        absDelta < bestUvDeltaMs &&
        typeof uvCandidate === "number" &&
        Number.isFinite(uvCandidate)
      ) {
        bestUvDeltaMs = absDelta;
        nearestHourUv = uvCandidate;
      }
    }
  }

  const precipitationMmHr = Math.max(0, finiteOr(cur.precipitation, 0));
  const rainMmHr = Math.max(0, finiteOr(cur.rain, precipitationMmHr));
  const effectiveRate = Math.max(precipitationMmHr, rainMmHr);

  const temperatureC = finiteOr(cur.temperature_2m, 30);
  const relativeHumidity = Math.max(0, Math.min(100, finiteOr(cur.relative_humidity_2m, 70)));
  const apparentTemperatureC = finiteOr(cur.apparent_temperature, temperatureC);
  const windSpeedKmh = Math.max(0, finiteOr(cur.wind_speed_10m, 8));
  const uvIndex = Math.max(
    0,
    finiteOr(cur.uv_index, nearestHourUv !== null ? nearestHourUv : 0)
  );

  return {
    lat: finiteOr(raw.latitude, fallbackLat),
    lng: finiteOr(raw.longitude, fallbackLng),
    modelElevationMeters: Math.max(0, finiteOr(raw.elevation, 10)),
    observedAt,
    fetchedAtMs: nowMs,
    temperatureC,
    relativeHumidity,
    apparentTemperatureC,
    windSpeedKmh,
    uvIndex,
    precipitationMmHr,
    rainMmHr,
    rainfallPast24hMm: Math.round(past24h * 10) / 10,
    rainfallNext24hMm: Math.round(next24h * 10) / 10,
    rainfallAdvisory: classifyPagasaRainfall(effectiveRate),
  };
}

function awaitInflightWithSignal(
  entry: InflightWeatherEntry,
  signal?: AbortSignal
): Promise<WeatherSnapshot> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  entry.waiters += 1;
  let released = false;

  const release = () => {
    if (released) return;
    released = true;
    entry.waiters = Math.max(0, entry.waiters - 1);
    if (entry.waiters === 0) {
      entry.controller.abort();
    }
  };

  return new Promise<WeatherSnapshot>((resolve, reject) => {
    const onAbort = () => {
      release();
      reject(createAbortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    entry.promise.then(
      (snapshot) => {
        signal?.removeEventListener("abort", onAbort);
        released = true;
        entry.waiters = Math.max(0, entry.waiters - 1);
        resolve(snapshot);
      },
      (err) => {
        signal?.removeEventListener("abort", onAbort);
        released = true;
        entry.waiters = Math.max(0, entry.waiters - 1);
        reject(err);
      }
    );
  });
}

export function getCachedWeatherSnapshot(lat: number, lng: number): WeatherSnapshot | null {
  const key = buildWeatherCacheKey(lat, lng);
  const hit = weatherCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAtMs) {
    weatherCache.delete(key);
    return null;
  }
  weatherCache.delete(key);
  weatherCache.set(key, hit);
  return hit.snapshot;
}

export function clearWeatherCacheForTesting(): void {
  weatherCache.clear();
  inflightWeather.clear();
}

/**
 * Fetch combined live weather (rainfall + thermal/humidity/wind/UV) from
 * Open-Meteo in a single keyless, CORS-safe request. Results are cached for
 * 10 minutes per ~2.7 km cell.
 */
export async function fetchOpenMeteoWeather(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<WeatherSnapshot> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new Error("Invalid coordinates for Open-Meteo weather query");
  }

  const key = buildWeatherCacheKey(lat, lng);
  const cached = getCachedWeatherSnapshot(lat, lng);
  if (cached) return cached;

  let entry = inflightWeather.get(key);
  if (!entry) {
    const controller = new AbortController();
    const timeoutHandle = globalThis.setTimeout(
      () => controller.abort(),
      WEATHER_FETCH_TIMEOUT_MS
    );

    const promise = (async () => {
      try {
        const params = new URLSearchParams({
          latitude: lat.toFixed(4),
          longitude: lng.toFixed(4),
          current:
            "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,wind_speed_10m,uv_index",
          hourly: "precipitation,uv_index",
          past_days: "1",
          forecast_days: "2",
          timezone: "Asia/Manila",
        });

        const res = await fetch(`${OPEN_METEO_ENDPOINT}?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Open-Meteo weather fetch failed (${res.status})`);
        }
        const json = (await res.json()) as OpenMeteoForecastPayload;
        const snapshot = parseOpenMeteoForecastResponse(json, lat, lng);

        if (weatherCache.size >= MAX_WEATHER_CACHE_ENTRIES) {
          const oldestKey = weatherCache.keys().next().value;
          if (oldestKey !== undefined) weatherCache.delete(oldestKey);
        }
        weatherCache.set(key, {
          snapshot,
          expiresAtMs: Date.now() + WEATHER_CACHE_TTL_MS,
        });

        return snapshot;
      } finally {
        globalThis.clearTimeout(timeoutHandle);
        inflightWeather.delete(key);
      }
    })();

    entry = { promise, controller, waiters: 0 };
    inflightWeather.set(key, entry);
  }

  return awaitInflightWithSignal(entry, signal);
}

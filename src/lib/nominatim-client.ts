const NOMINATIM_ORIGIN = "https://nominatim.openstreetmap.org";
const DEFAULT_TIMEOUT_MS = 10_000;
const MIN_REQUEST_INTERVAL_MS = 320;

let lastRequestTimestamp = 0;

export class NominatimError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "NominatimError";
    this.status = status;
  }
}

function createAbortError(): Error {
  const err = new Error("Request aborted");
  err.name = "AbortError";
  return err;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(createAbortError());

  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(createAbortError());
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Shared Nominatim JSON fetcher with:
 * - Polite minimum request spacing to avoid HTTP 429 bursts on chained lookups
 * - Hard timeout composed cleanly with caller's AbortSignal
 * - Safe JSON parsing resilient to HTML error pages from upstream proxies
 */
export async function fetchNominatimJson<T>(
  endpoint: "search" | "reverse" | "lookup",
  params: URLSearchParams,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<T> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const now = Date.now();
  const waitMs = Math.max(0, lastRequestTimestamp + MIN_REQUEST_INTERVAL_MS - now);
  if (waitMs > 0) {
    await sleepWithSignal(waitMs, signal);
  }
  lastRequestTimestamp = Date.now();

  const controller = new AbortController();
  let timedOut = false;

  const onParentAbort = () => controller.abort();
  signal?.addEventListener("abort", onParentAbort, { once: true });

  const timeoutHandle = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(
      `${NOMINATIM_ORIGIN}/${endpoint}?${params.toString()}`,
      {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      }
    );

    if (response.status === 429) {
      throw new NominatimError(
        "OSM geocoder rate limit reached. Wait a second and retry.",
        429
      );
    }

    if (!response.ok) {
      throw new NominatimError(
        `Nominatim ${endpoint} failed (${response.status})`,
        response.status
      );
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("json")) {
      throw new NominatimError("Unexpected non-JSON response from geocoder", 502);
    }

    return (await response.json()) as T;
  } catch (err) {
    if (timedOut) {
      throw new NominatimError("Geocoder request timed out. Please retry.", 408);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutHandle);
    signal?.removeEventListener("abort", onParentAbort);
  }
}

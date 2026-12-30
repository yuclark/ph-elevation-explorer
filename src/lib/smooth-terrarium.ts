import type * as MapLibreGL from "maplibre-gl";
import { TERRARIUM_DEM_URL } from "./ph-presets";
import {
  computeDemMetricsAtPixel,
  computeMultiScaleValleyDepth,
  decodeTerrariumPixels,
  encodeTerrariumRgb,
  getPixelMetersAtTile,
  lngLatToTilePixel,
  MAX_TILE_DIMENSION,
  smoothElevationsAdaptive,
  TILE_FETCH_TIMEOUT_MS,
  validateTileCoords,
  type DecodedDemTile,
  type DemPointMetrics,
} from "./dem-math";
import {
  isDemWorkerSupported,
  requestDemSampleFromWorker,
  requestTerrainTileFromWorker,
} from "./dem-worker-client";

export type { DecodedDemTile, DemPointMetrics };
export {
  computeDemMetricsAtPixel,
  computeMultiScaleValleyDepth,
  getPixelMetersAtTile,
  lngLatToTilePixel,
};

export const SMOOTH_TERRARIUM_PROTOCOL = "smooth-terrarium";
export const SMOOTH_TERRARIUM_URL = `${SMOOTH_TERRARIUM_PROTOCOL}://{z}/{x}/{y}`;

const MAX_DEM_CACHE_ENTRIES = 180;
const MAX_PNG_CACHE_ENTRIES = 160;

interface InflightDemEntry {
  promise: Promise<DecodedDemTile>;
  controller: AbortController;
  waiters: number;
}

const demGridCache = new Map<string, DecodedDemTile>();
const demGridInflight = new Map<string, InflightDemEntry>();
const terrainPngCache = new Map<string, ArrayBuffer>();
const terrainPngInflight = new Map<string, Promise<ArrayBuffer>>();
let isRegistered = false;

let fastPngModulePromise: Promise<typeof import("fast-png")> | null = null;
function loadFastPng() {
  if (!fastPngModulePromise) {
    fastPngModulePromise = import("fast-png");
  }
  return fastPngModulePromise;
}

/**
 * Pure-JS RGBA PNG encoder fallback (lazy-loaded so fast-png stays out of the initial main-thread bundle).
 */
export async function encodeRgbaPng(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Promise<ArrayBuffer> {
  const { encode: encodePng } = await loadFastPng();
  const data = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const pngBytes = encodePng(
    {
      width,
      height,
      data,
      channels: 4,
      depth: 8,
    },
    { zlib: { level: 0 } }
  );
  return pngBytes.buffer.slice(
    pngBytes.byteOffset,
    pngBytes.byteOffset + pngBytes.byteLength
  ) as ArrayBuffer;
}

function createTileAbortError(): Error {
  const err = new Error("Tile request aborted");
  err.name = "AbortError";
  return err;
}

function awaitDemEntryWithSignal(
  entry: InflightDemEntry,
  signal?: AbortSignal
): Promise<DecodedDemTile> {
  if (signal?.aborted) {
    return Promise.reject(createTileAbortError());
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

  return new Promise<DecodedDemTile>((resolve, reject) => {
    const onAbort = () => {
      release();
      reject(createTileAbortError());
    };

    signal?.addEventListener("abort", onAbort, { once: true });

    entry.promise.then(
      (tile) => {
        signal?.removeEventListener("abort", onAbort);
        released = true;
        entry.waiters = Math.max(0, entry.waiters - 1);
        resolve(tile);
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

export function getCachedDemTile(z: number, x: number, y: number): DecodedDemTile | undefined {
  const key = `${z}/${x}/${y}`;
  const hit = demGridCache.get(key);
  if (!hit) return undefined;
  demGridCache.delete(key);
  demGridCache.set(key, hit);
  return hit;
}

/**
 * Fallback main-thread fetch, decode, and despike for environments without Web Workers.
 */
export async function fetchDecodedDemTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<DecodedDemTile> {
  validateTileCoords(z, x, y);

  const key = `${z}/${x}/${y}`;
  const cached = getCachedDemTile(z, x, y);
  if (cached) return cached;

  let entry = demGridInflight.get(key);
  if (!entry) {
    const controller = new AbortController();
    const timeoutHandle = globalThis.setTimeout(
      () => controller.abort(),
      TILE_FETCH_TIMEOUT_MS
    );

    const promise = (async () => {
      try {
        const [{ convertIndexedToRgb, decode: decodePng }, res] = await Promise.all([
          loadFastPng(),
          fetch(
            TERRARIUM_DEM_URL.replace("{z}", String(z))
              .replace("{x}", String(x))
              .replace("{y}", String(y)),
            { signal: controller.signal }
          ),
        ]);

        if (!res.ok) {
          throw new Error(`Terrarium DEM tile ${key} failed (${res.status})`);
        }

        const rawBytes = new Uint8Array(await res.arrayBuffer());
        const decoded = decodePng(rawBytes);
        const w = decoded.width;
        const h = decoded.height;

        if (w <= 0 || h <= 0 || w > MAX_TILE_DIMENSION || h > MAX_TILE_DIMENSION) {
          throw new Error(`Unexpected DEM tile dimensions (${w}x${h}) for ${key}`);
        }

        const pixelData = decoded.palette
          ? convertIndexedToRgb(decoded)
          : decoded.data;
        const channels = decoded.palette ? 3 : decoded.channels;

        if (channels < 3 || pixelData.length < w * h * channels) {
          throw new Error(`Invalid Terrarium RGB channel layout (${channels}) for ${key}`);
        }

        const rawElev = decodeTerrariumPixels(pixelData, channels, w * h);
        const { terrain, analysis } = smoothElevationsAdaptive(rawElev, w, h, z);

        const tile: DecodedDemTile = {
          z,
          x,
          y,
          width: w,
          height: h,
          elevations: terrain,
          analysisElevations: analysis,
        };

        if (demGridCache.size >= MAX_DEM_CACHE_ENTRIES) {
          const oldestKey = demGridCache.keys().next().value;
          if (oldestKey !== undefined) demGridCache.delete(oldestKey);
        }
        demGridCache.set(key, tile);
        return tile;
      } finally {
        globalThis.clearTimeout(timeoutHandle);
        demGridInflight.delete(key);
      }
    })();

    entry = { promise, controller, waiters: 0 };
    demGridInflight.set(key, entry);
  }

  return awaitDemEntryWithSignal(entry, signal);
}

/**
 * Sample elevation, local slope %, and topographic depression at any coordinate
 * using the shared Terrarium DEM worker cache (fetches once if not yet cached).
 */
export async function sampleDemMetricsAtLngLat(
  lng: number,
  lat: number,
  z = 12,
  signal?: AbortSignal
): Promise<DemPointMetrics | null> {
  const clampedZ = Math.max(6, Math.min(12, Math.round(z)));
  const { x, y, px, py } = lngLatToTilePixel(lng, lat, clampedZ, 256);
  try {
    if (isDemWorkerSupported()) {
      return await requestDemSampleFromWorker(clampedZ, x, y, px, py, signal);
    }
    const tile = await fetchDecodedDemTile(clampedZ, x, y, signal);
    return computeDemMetricsAtPixel(tile, px, py);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return null;
  }
}

async function fetchAndSmoothTileFallback(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  validateTileCoords(z, x, y);

  const key = `${z}/${x}/${y}`;
  const cached = terrainPngCache.get(key);
  if (cached) {
    terrainPngCache.delete(key);
    terrainPngCache.set(key, cached);
    return cached.slice(0);
  }

  const inflight = terrainPngInflight.get(key);
  if (inflight) {
    const buf = await inflight;
    return buf.slice(0);
  }

  const encodePromise = (async () => {
    const [tile, { encode: encodePng }] = await Promise.all([
      fetchDecodedDemTile(z, x, y, signal),
      loadFastPng(),
    ]);
    const rgbOut = encodeTerrariumRgb(tile.elevations);
    const pngBytes = encodePng(
      {
        width: tile.width,
        height: tile.height,
        data: rgbOut,
        channels: 3,
        depth: 8,
      },
      { zlib: { level: 0 } }
    );
    const pngBuffer = pngBytes.buffer.slice(
      pngBytes.byteOffset,
      pngBytes.byteOffset + pngBytes.byteLength
    ) as ArrayBuffer;

    if (terrainPngCache.size >= MAX_PNG_CACHE_ENTRIES) {
      const oldestKey = terrainPngCache.keys().next().value;
      if (oldestKey !== undefined) terrainPngCache.delete(oldestKey);
    }
    terrainPngCache.set(key, pngBuffer);
    return pngBuffer;
  })().finally(() => {
    terrainPngInflight.delete(key);
  });

  terrainPngInflight.set(key, encodePromise);
  const result = await encodePromise;
  return result.slice(0);
}

export function registerSmoothTerrariumProtocol(maplibregl: typeof MapLibreGL): void {
  if (isRegistered) return;
  isRegistered = true;

  maplibregl.addProtocol(SMOOTH_TERRARIUM_PROTOCOL, async (params, abortController) => {
    const match = params.url.match(/smooth-terrarium:\/\/(\d+)\/(\d+)\/(\d+)/);
    if (!match) {
      throw new Error(`Invalid smooth-terrarium URL: ${params.url}`);
    }
    const z = Number.parseInt(match[1], 10);
    const x = Number.parseInt(match[2], 10);
    const y = Number.parseInt(match[3], 10);

    if (isDemWorkerSupported()) {
      const data = await requestTerrainTileFromWorker(z, x, y, abortController.signal);
      return { data };
    }

    const data = await fetchAndSmoothTileFallback(z, x, y, abortController.signal);
    return { data };
  });
}

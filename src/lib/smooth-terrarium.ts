import type * as MapLibreGL from "maplibre-gl";
import { convertIndexedToRgb, decode as decodePng, encode as encodePng } from "fast-png";
import { TERRARIUM_DEM_URL } from "./ph-presets";

export const SMOOTH_TERRARIUM_PROTOCOL = "smooth-terrarium";
export const SMOOTH_TERRARIUM_URL = `${SMOOTH_TERRARIUM_PROTOCOL}://{z}/{x}/{y}`;

const MAX_CACHE_ENTRIES = 160;
const MAX_TILE_ZOOM = 15;
const MAX_TILE_DIMENSION = 1024;
const TILE_FETCH_TIMEOUT_MS = 15_000;

interface InflightTileEntry {
  promise: Promise<ArrayBuffer>;
  controller: AbortController;
  waiters: number;
}

const tileCache = new Map<string, ArrayBuffer>();
const inflight = new Map<string, InflightTileEntry>();
let isRegistered = false;

function decodeTerrariumPixels(
  data: ArrayLike<number>,
  channels: number,
  pixelCount: number
): Float32Array {
  const out = new Float32Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * channels;
    out[i] = data[o] * 256 + data[o + 1] + data[o + 2] / 256 - 32768;
  }
  return out;
}

function encodeTerrariumRgb(elev: Float32Array): Uint8Array {
  const len = elev.length;
  const rgb = new Uint8Array(len * 3);
  for (let i = 0; i < len; i++) {
    const clamped = Math.max(-32768, Math.min(32767.996, elev[i]));
    const shifted = clamped + 32768;
    const r = Math.floor(shifted / 256);
    const rem = shifted - r * 256;
    const g = Math.floor(rem);
    const b = Math.min(255, Math.round((rem - g) * 256));
    const o = i * 3;
    rgb[o] = r;
    rgb[o + 1] = g;
    rgb[o + 2] = b;
  }
  return rgb;
}

/**
 * Separable [1, 4, 6, 4, 1] / 16 binomial Gaussian pass (horizontal + vertical).
 */
function gaussianPass5(
  src: Float32Array,
  tmp: Float32Array,
  dst: Float32Array,
  w: number,
  h: number
): void {
  const wMax = w - 1;
  const hMax = h - 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const xm2 = x > 1 ? x - 2 : 0;
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < wMax ? x + 1 : wMax;
      const xp2 = x < wMax - 1 ? x + 2 : wMax;
      tmp[row + x] =
        (src[row + xm2] +
          4 * src[row + xm1] +
          6 * src[row + x] +
          4 * src[row + xp1] +
          src[row + xp2]) *
        0.0625;
    }
  }

  for (let y = 0; y < h; y++) {
    const ym2 = (y > 1 ? y - 2 : 0) * w;
    const ym1 = (y > 0 ? y - 1 : 0) * w;
    const y0 = y * w;
    const yp1 = (y < hMax ? y + 1 : hMax) * w;
    const yp2 = (y < hMax - 1 ? y + 2 : hMax) * w;
    for (let x = 0; x < w; x++) {
      dst[y0 + x] =
        (tmp[ym2 + x] +
          4 * tmp[ym1 + x] +
          6 * tmp[y0 + x] +
          4 * tmp[yp1 + x] +
          tmp[yp2 + x]) *
        0.0625;
    }
  }
}

/**
 * Fast insertion sort for small fixed-length Float32Array buffers (n <= 16).
 */
function sortSmall(arr: Float32Array, len: number): void {
  for (let i = 1; i < len; i++) {
    const key = arr[i];
    let j = i - 1;
    while (j >= 0 && arr[j] > key) {
      arr[j + 1] = arr[j];
      j--;
    }
    arr[j + 1] = key;
  }
}

/**
 * Percentile-ring outlier rejection at a given pixel radius.
 * Uses p25/p50/p75 (IQR) of a 16-point ring so wide or clustered SRTM spikes cannot mask each other.
 */
function despikeRingPass(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  maxIqr: number,
  maxExcess: number
): Float32Array {
  const out = new Float32Array(src);
  const wMax = w - 1;
  const hMax = h - 1;

  const offsets: [number, number][] = [];
  for (let k = 0; k < 16; k++) {
    const angle = (k * Math.PI * 2) / 16;
    offsets.push([
      Math.round(Math.cos(angle) * radius),
      Math.round(Math.sin(angle) * radius),
    ]);
  }

  const samples = new Float32Array(16);

  for (let y = 0; y < h; y++) {
    const y0 = y * w;
    for (let x = 0; x < w; x++) {
      const idx = y0 + x;
      const v = src[idx];

      for (let k = 0; k < 16; k++) {
        const sx = Math.max(0, Math.min(wMax, x + offsets[k][0]));
        const sy = Math.max(0, Math.min(hMax, y + offsets[k][1]));
        samples[k] = src[sy * w + sx];
      }

      sortSmall(samples, 16);
      const p25 = samples[3];
      const p50 = samples[7];
      const p75 = samples[11];
      const iqr = p75 - p25;

      if (iqr < maxIqr && (v - p75 > maxExcess || p25 - v > maxExcess)) {
        out[idx] = p50;
      }
    }
  }

  return out;
}

function despikeElevations(raw: Float32Array, w: number, h: number): Float32Array {
  const pass1 = despikeRingPass(raw, w, h, 5, 34, 16);
  return despikeRingPass(pass1, w, h, 9, 44, 20);
}

/**
 * Relief-adaptive elevation smoother:
 * - Despikes isolated and clustered SRTM radar/tower needle outliers.
 * - Suppresses high-frequency SRTM 30m building/canopy radar noise in flat urban
 *   and coastal plains (eliminating wobbly roads at high zoom).
 * - Preserves steep mountain ridges, volcano cones, and escarpments.
 * - Flattens sub-meter coastal/ocean speckle cleanly to sea level.
 */
function smoothElevationsAdaptive(
  raw: Float32Array,
  w: number,
  h: number,
  z: number
): Float32Array {
  const cleaned = z >= 10 ? despikeElevations(raw, w, h) : raw;
  const n = w * h;
  const tmp = new Float32Array(n);

  const gentle = new Float32Array(n);
  gaussianPass5(cleaned, tmp, gentle, w, h);

  if (z <= 8) {
    for (let i = 0; i < n; i++) {
      if (gentle[i] <= 0.4) gentle[i] = 0;
    }
    return gentle;
  }

  let cur = new Float32Array(gentle);
  let nxt = new Float32Array(n);
  const strongPasses = z >= 11 ? 10 : 5;
  for (let p = 0; p < strongPasses; p++) {
    gaussianPass5(cur, tmp, nxt, w, h);
    const swap = cur;
    cur = nxt;
    nxt = swap;
  }
  const smooth = cur;

  const out = new Float32Array(n);
  const wMax = w - 1;
  const hMax = h - 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const ym = (y > 0 ? y - 1 : 0) * w;
    const yp = (y < hMax ? y + 1 : hMax) * w;

    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const sVal = smooth[idx];

      if (sVal <= 0.6 && gentle[idx] <= 1.5) {
        out[idx] = 0;
        continue;
      }

      const xm = x > 0 ? x - 1 : 0;
      const xp = x < wMax ? x + 1 : wMax;

      const gx = (smooth[row + xp] - smooth[row + xm]) * 0.5;
      const gy = (smooth[yp + x] - smooth[ym + x]) * 0.5;
      const slope = Math.hypot(gx, gy);

      const slopeT = Math.max(0, Math.min(1, (slope - 2.2) / 6.8));
      const altT = Math.max(0, Math.min(1, (sVal - 90) / 170));
      const mountainWeight = Math.max(slopeT, altT * 0.85);
      const t = mountainWeight * mountainWeight * (3 - 2 * mountainWeight);

      const blended = sVal * (1 - t) + gentle[idx] * t;
      out[idx] = blended <= 0.5 ? 0 : blended;
    }
  }

  return out;
}

function createTileAbortError(): Error {
  const err = new Error("Tile request aborted");
  err.name = "AbortError";
  return err;
}

function awaitEntryWithSignal(
  entry: InflightTileEntry,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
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

  return new Promise<ArrayBuffer>((resolve, reject) => {
    const onAbort = () => {
      release();
      reject(createTileAbortError());
    };

    signal?.addEventListener("abort", onAbort, { once: true });

    entry.promise.then(
      (buf) => {
        signal?.removeEventListener("abort", onAbort);
        released = true;
        entry.waiters = Math.max(0, entry.waiters - 1);
        resolve(buf.slice(0));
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

/**
 * Pure-JS PNG fetch, decode, smooth, and re-encode pipeline.
 * Avoids HTMLCanvasElement / OffscreenCanvas entirely so privacy browsers
 * (Brave Shields, Firefox RFP) cannot inject canvas fingerprint noise into
 * Terrarium RGB channels (where +1 in Red = +256m terrain spike).
 */
async function fetchAndSmoothTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const maxCoord = 1 << z;
  if (
    !Number.isInteger(z) ||
    z < 0 ||
    z > MAX_TILE_ZOOM ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= maxCoord ||
    y >= maxCoord
  ) {
    throw new Error(`Out-of-range Terrarium DEM tile coordinate: ${z}/${x}/${y}`);
  }

  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) {
    tileCache.delete(key);
    tileCache.set(key, cached);
    return cached.slice(0);
  }

  let entry = inflight.get(key);
  if (!entry) {
    const controller = new AbortController();
    const timeoutHandle = globalThis.setTimeout(
      () => controller.abort(),
      TILE_FETCH_TIMEOUT_MS
    );

    const promise = (async () => {
      try {
        const remoteUrl = TERRARIUM_DEM_URL.replace("{z}", String(z))
          .replace("{x}", String(x))
          .replace("{y}", String(y));

        const res = await fetch(remoteUrl, { signal: controller.signal });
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
        const smoothElev = smoothElevationsAdaptive(rawElev, w, h, z);
        const rgbOut = encodeTerrariumRgb(smoothElev);

        const pngBytes = encodePng({
          width: w,
          height: h,
          data: rgbOut,
          channels: 3,
          depth: 8,
        });

        const pngBuffer = pngBytes.buffer.slice(
          pngBytes.byteOffset,
          pngBytes.byteOffset + pngBytes.byteLength
        ) as ArrayBuffer;

        if (tileCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = tileCache.keys().next().value;
          if (oldestKey !== undefined) tileCache.delete(oldestKey);
        }
        tileCache.set(key, pngBuffer);
        return pngBuffer;
      } finally {
        globalThis.clearTimeout(timeoutHandle);
        inflight.delete(key);
      }
    })();

    entry = { promise, controller, waiters: 0 };
    inflight.set(key, entry);
  }

  return awaitEntryWithSignal(entry, signal);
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

    const data = await fetchAndSmoothTile(z, x, y, abortController.signal);
    return { data };
  });
}

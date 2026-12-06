import type * as MapLibreGL from "maplibre-gl";
import { convertIndexedToRgb, decode as decodePng, encode as encodePng } from "fast-png";
import { TERRARIUM_DEM_URL } from "./ph-presets";

export const SMOOTH_TERRARIUM_PROTOCOL = "smooth-terrarium";
export const SMOOTH_TERRARIUM_URL = `${SMOOTH_TERRARIUM_PROTOCOL}://{z}/{x}/{y}`;

const MAX_DEM_CACHE_ENTRIES = 180;
const MAX_PNG_CACHE_ENTRIES = 160;
const MAX_TILE_ZOOM = 15;
const MAX_TILE_DIMENSION = 1024;
const TILE_FETCH_TIMEOUT_MS = 15_000;
const EARTH_CIRCUMFERENCE_METERS = 40_075_016.686;

export interface DecodedDemTile {
  z: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Relief-adaptive smoothed elevation grid (clamped >= 0) for 3D terrain & hillshade. */
  elevations: Float32Array;
  /** Despiked elevation grid preserving negative bathymetry and sub-meter coastal basins. */
  analysisElevations: Float32Array;
}

export interface DemPointMetrics {
  elevationMeters: number;
  slopePercent: number;
  depressionMeters: number;
  isWater: boolean;
}

interface InflightDemEntry {
  promise: Promise<DecodedDemTile>;
  controller: AbortController;
  waiters: number;
}

const demGridCache = new Map<string, DecodedDemTile>();
const demGridInflight = new Map<string, InflightDemEntry>();
const terrainPngCache = new Map<string, ArrayBuffer>();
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
 * Pure-JS RGBA PNG encoder shared across custom analytical raster protocols.
 * Avoids canvas readback so privacy browsers cannot inject fingerprint noise.
 */
export function encodeRgbaPng(
  rgba: Uint8Array,
  width: number,
  height: number
): ArrayBuffer {
  const pngBytes = encodePng({
    width,
    height,
    data: rgba,
    channels: 4,
    depth: 8,
  });
  return pngBytes.buffer.slice(
    pngBytes.byteOffset,
    pngBytes.byteOffset + pngBytes.byteLength
  ) as ArrayBuffer;
}

/**
 * Ground resolution in meters per pixel at the center of a Web Mercator tile (z, y).
 */
export function getPixelMetersAtTile(z: number, y: number, tileSize = 256): number {
  const n = Math.pow(2, z);
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
  const cosLat = Math.max(0.15, Math.cos(latRad));
  return (EARTH_CIRCUMFERENCE_METERS * cosLat) / (n * tileSize);
}

/**
 * Convert WGS84 longitude/latitude to Web Mercator tile coordinates and pixel index.
 */
export function lngLatToTilePixel(
  lng: number,
  lat: number,
  z: number,
  tileSize = 256
): { x: number; y: number; px: number; py: number } {
  const n = Math.pow(2, z);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const xFloat = ((lng + 180) / 360) * n;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const maxCoord = n - 1;
  const x = Math.max(0, Math.min(maxCoord, Math.floor(xFloat)));
  const y = Math.max(0, Math.min(maxCoord, Math.floor(yFloat)));
  const px = Math.max(0, Math.min(tileSize - 1, Math.floor((xFloat - x) * tileSize)));
  const py = Math.max(0, Math.min(tileSize - 1, Math.floor((yFloat - y) * tileSize)));

  return { x, y, px, py };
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
 * Build an analytical elevation grid that preserves negative ocean bathymetry
 * and sub-meter coastal lowlands while marking completely flat 0.0m open-sea
 * sheets below -0.5m so analytical overlays never paint open ocean as land.
 */
function buildAnalysisElevations(
  raw: Float32Array,
  cleaned: Float32Array,
  gentle: Float32Array,
  w: number,
  h: number
): Float32Array {
  const n = w * h;
  const out = new Float32Array(n);
  const wMax = w - 1;
  const hMax = h - 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const ym2 = (y > 1 ? y - 2 : 0) * w;
    const yp2 = (y < hMax - 1 ? y + 2 : hMax) * w;

    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const rVal = raw[idx];

      if (rVal <= -0.5) {
        out[idx] = rVal;
        continue;
      }

      const cVal = cleaned[idx];
      if (cVal <= 0.02) {
        const xm2 = x > 1 ? x - 2 : 0;
        const xp2 = x < wMax - 1 ? x + 2 : wMax;
        if (
          cleaned[row + xm2] <= 0.02 &&
          cleaned[row + xp2] <= 0.02 &&
          cleaned[ym2 + x] <= 0.02 &&
          cleaned[yp2 + x] <= 0.02
        ) {
          out[idx] = -1.0;
          continue;
        }
      }

      out[idx] = gentle[idx];
    }
  }

  return out;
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
): { terrain: Float32Array; analysis: Float32Array } {
  const cleaned = z >= 10 ? despikeElevations(raw, w, h) : raw;
  const n = w * h;
  const tmp = new Float32Array(n);

  const gentle = new Float32Array(n);
  gaussianPass5(cleaned, tmp, gentle, w, h);

  const analysis = buildAnalysisElevations(raw, cleaned, gentle, w, h);

  if (z <= 8) {
    const terrain = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      terrain[i] = gentle[i] <= 0.4 ? 0 : gentle[i];
    }
    return { terrain, analysis };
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

  const terrain = new Float32Array(n);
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
        terrain[idx] = 0;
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
      terrain[idx] = blended <= 0.5 ? 0 : blended;
    }
  }

  return { terrain, analysis };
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

function validateTileCoords(z: number, x: number, y: number): void {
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
 * Fetch, decode, and despike a Terrarium DEM tile once into a shared LRU cache
 * so 3D terrain rendering and all custom analytical raster protocols (flood,
 * urban heat, walkability) reuse the exact same Float32Array elevation grid
 * without double-fetching AWS Terrarium tiles.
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

const LOCAL_RING_DIRS: readonly [number, number][] = [
  [-6, 0],
  [6, 0],
  [0, -6],
  [0, 6],
  [-4, -4],
  [4, -4],
  [-4, 4],
  [4, 4],
];

const BROAD_RING_DIRS: readonly [number, number][] = [
  [-24, 0],
  [24, 0],
  [0, -24],
  [0, 24],
  [-17, -17],
  [17, -17],
  [-17, 17],
  [17, 17],
];

/**
 * Multi-scale topographic valley depth (positive = confined lower than surrounding
 * local ~200m and watershed-scale ~800m rings; negative = raised terrace or ridge).
 * Prevents broad flat raised plains from being misclassified as flood sinks.
 */
export function computeMultiScaleValleyDepth(
  grid: Float32Array,
  w: number,
  h: number,
  px: number,
  py: number
): number {
  const wMax = w - 1;
  const hMax = h - 1;
  const cx = Math.max(0, Math.min(wMax, px));
  const cy = Math.max(0, Math.min(hMax, py));
  const centerRaw = grid[cy * w + cx];
  if (!Number.isFinite(centerRaw) || centerRaw <= -0.5) return 0;
  const center = Math.max(0, centerRaw);

  let localSum = 0;
  let localCount = 0;
  for (let i = 0; i < LOCAL_RING_DIRS.length; i++) {
    const sx = Math.max(0, Math.min(wMax, cx + LOCAL_RING_DIRS[i][0]));
    const sy = Math.max(0, Math.min(hMax, cy + LOCAL_RING_DIRS[i][1]));
    const v = grid[sy * w + sx];
    if (Number.isFinite(v) && v > -0.5) {
      localSum += Math.max(0, v);
      localCount++;
    }
  }

  let broadSum = 0;
  let broadCount = 0;
  for (let i = 0; i < BROAD_RING_DIRS.length; i++) {
    const sx = Math.max(0, Math.min(wMax, cx + BROAD_RING_DIRS[i][0]));
    const sy = Math.max(0, Math.min(hMax, cy + BROAD_RING_DIRS[i][1]));
    const v = grid[sy * w + sx];
    if (Number.isFinite(v) && v > -0.5) {
      broadSum += Math.max(0, v);
      broadCount++;
    }
  }

  const localTpi = localCount > 0 ? localSum / localCount - center : 0;
  const broadTpi = broadCount > 0 ? broadSum / broadCount - center : localTpi;

  // Points elevated above their ~800m surroundings shed runoff rather than pooling it
  if (broadTpi < -2.0) {
    return Math.max(-50, Math.min(0, broadTpi));
  }

  const combined = Math.max(localTpi * 0.6 + broadTpi * 0.4, broadTpi * 0.8);
  return Math.max(-50, Math.min(50, combined));
}

/**
 * Compute local elevation, slope %, and multi-scale topographic valley depth
 * at a pixel inside a decoded DEM tile.
 */
export function computeDemMetricsAtPixel(
  tile: DecodedDemTile,
  px: number,
  py: number
): DemPointMetrics {
  const { width: w, height: h, analysisElevations: grid, z, y } = tile;
  const cx = Math.max(0, Math.min(w - 1, px));
  const cy = Math.max(0, Math.min(h - 1, py));
  const center = grid[cy * w + cx];

  if (!Number.isFinite(center) || center <= -0.5) {
    return {
      elevationMeters: Number.isFinite(center) ? center : 0,
      slopePercent: 0,
      depressionMeters: 0,
      isWater: true,
    };
  }

  const pixelMeters = getPixelMetersAtTile(z, y, w);
  const xm = cx > 0 ? cx - 1 : 0;
  const xp = cx < w - 1 ? cx + 1 : w - 1;
  const ym = cy > 0 ? cy - 1 : 0;
  const yp = cy < h - 1 ? cy + 1 : h - 1;

  const left = Math.max(0, grid[cy * w + xm]);
  const right = Math.max(0, grid[cy * w + xp]);
  const up = Math.max(0, grid[ym * w + cx]);
  const down = Math.max(0, grid[yp * w + cx]);

  const dxMeters = Math.max(1, (xp - xm) * pixelMeters);
  const dyMeters = Math.max(1, (yp - ym) * pixelMeters);
  const dzdx = (right - left) / dxMeters;
  const dzdy = (down - up) / dyMeters;
  const slopePercent = Math.min(100, Math.hypot(dzdx, dzdy) * 100);

  const depressionMeters = computeMultiScaleValleyDepth(grid, w, h, cx, cy);

  return {
    elevationMeters: Math.max(0, center),
    slopePercent,
    depressionMeters,
    isWater: false,
  };
}

/**
 * Sample elevation, local slope %, and topographic depression at any coordinate
 * using the shared Terrarium DEM cache (fetches once if not yet cached).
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
    const tile = await fetchDecodedDemTile(clampedZ, x, y, signal);
    return computeDemMetricsAtPixel(tile, px, py);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return null;
  }
}

/**
 * Pure-JS PNG fetch, decode, smooth, and re-encode pipeline for smooth-terrarium://.
 */
async function fetchAndSmoothTile(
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

  const tile = await fetchDecodedDemTile(z, x, y, signal);
  const rgbOut = encodeTerrariumRgb(tile.elevations);
  const pngBytes = encodePng({
    width: tile.width,
    height: tile.height,
    data: rgbOut,
    channels: 3,
    depth: 8,
  });
  const pngBuffer = pngBytes.buffer.slice(
    pngBytes.byteOffset,
    pngBytes.byteOffset + pngBytes.byteLength
  ) as ArrayBuffer;

  if (terrainPngCache.size >= MAX_PNG_CACHE_ENTRIES) {
    const oldestKey = terrainPngCache.keys().next().value;
    if (oldestKey !== undefined) terrainPngCache.delete(oldestKey);
  }
  terrainPngCache.set(key, pngBuffer);
  return pngBuffer.slice(0);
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

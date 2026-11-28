import type * as MapLibreGL from "maplibre-gl";
import { TERRARIUM_DEM_URL } from "./ph-presets";

export const SMOOTH_TERRARIUM_PROTOCOL = "smooth-terrarium";
export const SMOOTH_TERRARIUM_URL = `${SMOOTH_TERRARIUM_PROTOCOL}://{z}/{x}/{y}`;

const MAX_CACHE_ENTRIES = 160;
const tileCache = new Map<string, ArrayBuffer>();
const inflight = new Map<string, Promise<ArrayBuffer>>();
let isRegistered = false;

function decodeTerrarium(rgba: Uint8ClampedArray, size: number): Float32Array {
  const out = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const o = i * 4;
    out[i] = rgba[o] * 256 + rgba[o + 1] + rgba[o + 2] / 256 - 32768;
  }
  return out;
}

function encodeTerrarium(elev: Float32Array, rgba: Uint8ClampedArray): void {
  const len = elev.length;
  for (let i = 0; i < len; i++) {
    const clamped = Math.max(-32768, Math.min(32767.996, elev[i]));
    const shifted = clamped + 32768;
    const r = Math.floor(shifted / 256);
    const rem = shifted - r * 256;
    const g = Math.floor(rem);
    const b = Math.min(255, Math.round((rem - g) * 256));
    const o = i * 4;
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = 255;
  }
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

  // Horizontal pass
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

  // Vertical pass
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
 * Remove isolated 1-3px SRTM radar/building/tower spikes and pits before smoothing.
 * Real mountains and ridges rise continuously across a 3px (~115m) neighborhood,
 * whereas urban radar glitches shoot sharply above flat surrounding terrain.
 */
function despikeElevations(raw: Float32Array, w: number, h: number): Float32Array {
  const n = w * h;
  const pass1 = new Float32Array(raw);
  const wMax = w - 1;
  const hMax = h - 1;

  // Pass 1: 3x3 single-pixel spike/pit rejection via 8-neighbor bounds
  const ring8 = new Float32Array(8);
  for (let y = 0; y < h; y++) {
    const ym = (y > 0 ? y - 1 : 0) * w;
    const y0 = y * w;
    const yp = (y < hMax ? y + 1 : hMax) * w;

    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < wMax ? x + 1 : wMax;
      const idx = y0 + x;
      const v = raw[idx];

      ring8[0] = raw[ym + xm];
      ring8[1] = raw[ym + x];
      ring8[2] = raw[ym + xp];
      ring8[3] = raw[y0 + xm];
      ring8[4] = raw[y0 + xp];
      ring8[5] = raw[yp + xm];
      ring8[6] = raw[yp + x];
      ring8[7] = raw[yp + xp];

      let min8 = ring8[0];
      let max8 = ring8[0];
      let sum8 = 0;
      for (let k = 0; k < 8; k++) {
        const nk = ring8[k];
        if (nk < min8) min8 = nk;
        if (nk > max8) max8 = nk;
        sum8 += nk;
      }

      if (v - max8 > 16 || min8 - v > 16) {
        pass1[idx] = sum8 * 0.125;
      }
    }
  }

  // Pass 2: Multi-pixel urban needle spike rejection using a radius-3px (~115m) ring
  const out = new Float32Array(pass1);
  const offsets: [number, number][] = [
    [-3, -1], [-3, 0], [-3, 1],
    [-1, -3], [0, -3], [1, -3],
    [3, -1], [3, 0], [3, 1],
    [-1, 3], [0, 3], [1, 3],
    [-2, -2], [2, -2], [-2, 2], [2, 2],
  ];

  for (let y = 0; y < h; y++) {
    const y0 = y * w;
    for (let x = 0; x < w; x++) {
      const idx = y0 + x;
      const v = pass1[idx];

      let ringMin = Infinity;
      let ringMax = -Infinity;
      let ringSum = 0;
      for (let k = 0; k < offsets.length; k++) {
        const sx = Math.max(0, Math.min(wMax, x + offsets[k][0]));
        const sy = Math.max(0, Math.min(hMax, y + offsets[k][1]));
        const sv = pass1[sy * w + sx];
        if (sv < ringMin) ringMin = sv;
        if (sv > ringMax) ringMax = sv;
        ringSum += sv;
      }

      const ringMean = ringSum / offsets.length;
      const ringSpread = ringMax - ringMin;

      // If surrounding 115m ring is flat/gentle (< 42m spread) but center shoots > 18m above ringMax
      // (or drops > 18m below ringMin), it is a radar/skyscraper spike or void pit — replace with ringMean.
      if (ringSpread < 42 && (v - ringMax > 18 || ringMin - v > 18)) {
        out[idx] = ringMean;
      } else if (ringMean < 140 && Math.abs(v - ringMean) > 45 && ringSpread < 65) {
        out[idx] = ringMean;
      }
    }
  }

  return out;
}

/**
 * Relief-adaptive elevation smoother:
 * - Despikes isolated SRTM radar/tower needle outliers.
 * - Suppresses high-frequency SRTM 30m building/canopy radar noise in flat urban
 *   and coastal plains (eliminating the "wobbly" road/city artifact at high zoom).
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

  // Light smoothing (1 pass) — removes single-pixel SRTM spikes while preserving ridges
  const gentle = new Float32Array(n);
  gaussianPass5(cleaned, tmp, gentle, w, h);

  // At low overview zooms (z <= 8), light smoothing is plenty
  if (z <= 8) {
    for (let i = 0; i < n; i++) {
      if (gentle[i] <= 0.4) gentle[i] = 0;
    }
    return gentle;
  }

  // Strong smoothing (8 passes, sigma ~ 4px) — eliminates urban building/tree DSM bumps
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

  // Blend based on macro slope (from `smooth`) and altitude:
  // Flat lowlands & cities -> ~100% smooth; steep mountains -> ~100% gentle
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

      // Flatten ocean/tidal speckle
      if (sVal <= 0.6 && gentle[idx] <= 1.5) {
        out[idx] = 0;
        continue;
      }

      const xm = x > 0 ? x - 1 : 0;
      const xp = x < wMax ? x + 1 : wMax;

      const gx = (smooth[row + xp] - smooth[row + xm]) * 0.5;
      const gy = (smooth[yp + x] - smooth[ym + x]) * 0.5;
      const slope = Math.hypot(gx, gy); // meters per pixel

      // Smoothstep mountain weight from slope (2.5m/px .. 9m/px) and altitude (90m .. 260m)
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

async function encodeImageDataToPng(
  rgba: Uint8ClampedArray,
  w: number,
  h: number
): Promise<ArrayBuffer> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D context on OffscreenCanvas");
    const img = ctx.createImageData(w, h);
    img.data.set(rgba);
    ctx.putImageData(img, 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return blob.arrayBuffer();
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to acquire 2D context on canvas");
  const img = ctx.createImageData(w, h);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);

  return new Promise<ArrayBuffer>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Failed to encode smoothed Terrarium PNG"));
        return;
      }
      blob.arrayBuffer().then(resolve, reject);
    }, "image/png");
  });
}

async function fetchAndSmoothTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) {
    // Refresh LRU order
    tileCache.delete(key);
    tileCache.set(key, cached);
    return cached.slice(0);
  }

  const existing = inflight.get(key);
  if (existing) {
    const buf = await existing;
    return buf.slice(0);
  }

  const job = (async () => {
    const remoteUrl = TERRARIUM_DEM_URL.replace("{z}", String(z))
      .replace("{x}", String(x))
      .replace("{y}", String(y));

    const res = await fetch(remoteUrl, { signal });
    if (!res.ok) {
      throw new Error(`Terrarium DEM tile ${key} failed (${res.status})`);
    }

    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob, {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const w = bitmap.width;
    const h = bitmap.height;

    let rgba: Uint8ClampedArray;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("OffscreenCanvas 2D unavailable");
      ctx.drawImage(bitmap, 0, 0);
      rgba = ctx.getImageData(0, 0, w, h).data;
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas 2D unavailable");
      ctx.drawImage(bitmap, 0, 0);
      rgba = ctx.getImageData(0, 0, w, h).data;
    }
    bitmap.close();

    const rawElev = decodeTerrarium(rgba, w * h);
    const smoothElev = smoothElevationsAdaptive(rawElev, w, h, z);
    encodeTerrarium(smoothElev, rgba);

    const pngBuffer = await encodeImageDataToPng(rgba, w, h);

    if (tileCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = tileCache.keys().next().value;
      if (oldestKey !== undefined) tileCache.delete(oldestKey);
    }
    tileCache.set(key, pngBuffer);
    return pngBuffer;
  })();

  inflight.set(key, job);
  try {
    const result = await job;
    return result.slice(0);
  } finally {
    inflight.delete(key);
  }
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

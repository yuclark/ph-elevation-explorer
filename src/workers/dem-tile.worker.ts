import { convertIndexedToRgb, decode as decodePng, encode as encodePng } from "fast-png";
import { TERRARIUM_DEM_URL } from "../lib/ph-presets";
import {
  computeDemMetricsAtPixel,
  decodeTerrariumPixels,
  encodeTerrariumRgba,
  MAX_TILE_DIMENSION,
  smoothElevationsAdaptive,
  TILE_FETCH_TIMEOUT_MS,
  validateTileCoords,
  type DecodedDemTile,
  type DemPointMetrics,
} from "../lib/dem-math";
import {
  renderFloodRiseTileRgba,
  renderFloodSusceptibilityTileRgba,
  renderUrbanHeatTileRgba,
} from "../lib/analysis-render";

const MAX_WORKER_DEM_CACHE = 96;

interface InflightDemEntry {
  promise: Promise<DecodedDemTile>;
  controller: AbortController;
  waiters: number;
}

type WorkerRequest =
  | { type: "terrain"; id: number; z: number; x: number; y: number }
  | {
      type: "flood";
      id: number;
      mode: "rise" | "susceptibility";
      depthDeci: number;
      z: number;
      x: number;
      y: number;
    }
  | {
      type: "heat";
      id: number;
      tempDeci: number;
      baseElevM: number;
      z: number;
      x: number;
      y: number;
    }
  | { type: "sample"; id: number; z: number; x: number; y: number; px: number; py: number }
  | { type: "abort"; id: number };

type WorkerResponse =
  | { id: number; ok: true; kind: "bitmap"; bitmap: ImageBitmap }
  | { id: number; ok: true; kind: "png"; buffer: ArrayBuffer }
  | { id: number; ok: true; kind: "metrics"; metrics: DemPointMetrics }
  | { id: number; ok: false; aborted: boolean; error: string };

const demGridCache = new Map<string, DecodedDemTile>();
const demGridInflight = new Map<string, InflightDemEntry>();
const activeRequestAborts = new Map<number, AbortController>();

interface WorkerGlobalLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
}
const workerSelf = self as unknown as WorkerGlobalLike;

const CAN_CREATE_BITMAP_IN_WORKER =
  typeof createImageBitmap === "function" && typeof ImageData === "function";

function createAbortError(): Error {
  const err = new Error("Tile request aborted");
  err.name = "AbortError";
  return err;
}

function getCachedTile(key: string): DecodedDemTile | undefined {
  const hit = demGridCache.get(key);
  if (!hit) return undefined;
  demGridCache.delete(key);
  demGridCache.set(key, hit);
  return hit;
}

function awaitEntryWithSignal(
  entry: InflightDemEntry,
  signal: AbortSignal
): Promise<DecodedDemTile> {
  if (signal.aborted) {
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

  return new Promise<DecodedDemTile>((resolve, reject) => {
    const onAbort = () => {
      release();
      reject(createAbortError());
    };

    signal.addEventListener("abort", onAbort, { once: true });

    entry.promise.then(
      (tile) => {
        signal.removeEventListener("abort", onAbort);
        released = true;
        entry.waiters = Math.max(0, entry.waiters - 1);
        resolve(tile);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        released = true;
        entry.waiters = Math.max(0, entry.waiters - 1);
        reject(err);
      }
    );
  });
}

async function fetchDecodedDemTileInWorker(
  z: number,
  x: number,
  y: number,
  signal: AbortSignal
): Promise<DecodedDemTile> {
  validateTileCoords(z, x, y);

  const key = `${z}/${x}/${y}`;
  const cached = getCachedTile(key);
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

        const pixelData = decoded.palette ? convertIndexedToRgb(decoded) : decoded.data;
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

        if (demGridCache.size >= MAX_WORKER_DEM_CACHE) {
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

  return awaitEntryWithSignal(entry, signal);
}

async function sendRgbaAsBitmapOrPng(
  id: number,
  rgba: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) {
    throw createAbortError();
  }

  if (CAN_CREATE_BITMAP_IN_WORKER) {
    const bitmap = await createImageBitmap(new ImageData(rgba, width, height), {
      colorSpaceConversion: "none",
    });
    if (signal.aborted) {
      bitmap.close();
      throw createAbortError();
    }
    const resp: WorkerResponse = { id, ok: true, kind: "bitmap", bitmap };
    workerSelf.postMessage(resp, [bitmap]);
    return;
  }

  // Fallback for environments without createImageBitmap in workers: uncompressed PNG (level 0 = instant)
  const pngBytes = encodePng(
    { width, height, data: new Uint8Array(rgba.buffer), channels: 4, depth: 8 },
    { zlib: { level: 0 } }
  );
  const buffer = pngBytes.buffer.slice(
    pngBytes.byteOffset,
    pngBytes.byteOffset + pngBytes.byteLength
  ) as ArrayBuffer;
  const resp: WorkerResponse = { id, ok: true, kind: "png", buffer };
  workerSelf.postMessage(resp, [buffer]);
}

workerSelf.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  if (msg.type === "abort") {
    const ctrl = activeRequestAborts.get(msg.id);
    if (ctrl) {
      ctrl.abort();
      activeRequestAborts.delete(msg.id);
    }
    return;
  }

  const controller = new AbortController();
  activeRequestAborts.set(msg.id, controller);

  void (async () => {
    try {
      const tile = await fetchDecodedDemTileInWorker(
        msg.z,
        msg.x,
        msg.y,
        controller.signal
      );

      if (controller.signal.aborted) {
        throw createAbortError();
      }

      if (msg.type === "terrain") {
        const rgba = encodeTerrariumRgba(tile.elevations);
        await sendRgbaAsBitmapOrPng(msg.id, rgba, tile.width, tile.height, controller.signal);
      } else if (msg.type === "flood") {
        const rgba =
          msg.mode === "rise"
            ? renderFloodRiseTileRgba(
                tile.analysisElevations,
                tile.width,
                tile.height,
                msg.depthDeci / 10
              )
            : renderFloodSusceptibilityTileRgba(
                tile.analysisElevations,
                tile.width,
                tile.height,
                msg.z,
                msg.y
              );
        await sendRgbaAsBitmapOrPng(msg.id, rgba, tile.width, tile.height, controller.signal);
      } else if (msg.type === "heat") {
        const rgba = renderUrbanHeatTileRgba(
          tile.analysisElevations,
          tile.width,
          tile.height,
          msg.tempDeci / 10,
          msg.baseElevM
        );
        await sendRgbaAsBitmapOrPng(msg.id, rgba, tile.width, tile.height, controller.signal);
      } else if (msg.type === "sample") {
        const metrics = computeDemMetricsAtPixel(tile, msg.px, msg.py);
        const resp: WorkerResponse = { id: msg.id, ok: true, kind: "metrics", metrics };
        workerSelf.postMessage(resp);
      }
    } catch (err) {
      const isAborted =
        controller.signal.aborted || (err instanceof Error && err.name === "AbortError");
      const resp: WorkerResponse = {
        id: msg.id,
        ok: false,
        aborted: isAborted,
        error: err instanceof Error ? err.message : String(err),
      };
      workerSelf.postMessage(resp);
    } finally {
      activeRequestAborts.delete(msg.id);
    }
  })();
};

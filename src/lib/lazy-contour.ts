import type * as MapLibreGL from "maplibre-gl";
import { PH_CONTOUR_THRESHOLDS, TERRARIUM_DEM_URL } from "./ph-presets";

export const PH_CONTOUR_PROTOCOL = "ph-contour";
export const PH_CONTOUR_TILE_URL = `${PH_CONTOUR_PROTOCOL}://{z}/{x}/{y}`;

type ContourWorkerResponse =
  | { id: number; ok: true; buffer: ArrayBuffer }
  | { id: number; ok: false; aborted: boolean; error: string };

interface PendingContourRequest {
  resolve: (buffer: ArrayBuffer) => void;
  reject: (err: Error) => void;
  cleanupAbort?: () => void;
}

let isRegistered = false;
let contourWorker: Worker | null = null;
let workerUnavailable = false;
let nextId = 1;
const pending = new Map<number, PendingContourRequest>();

let fallbackManagerPromise: Promise<{
  fetchTile: (z: number, x: number, y: number, controller: AbortController) => Promise<ArrayBuffer>;
}> | null = null;

function createAbortError(): Error {
  const err = new Error("Contour tile request aborted");
  err.name = "AbortError";
  return err;
}

function getOrCreateContourWorker(): Worker | null {
  if (workerUnavailable || typeof window === "undefined" || typeof Worker === "undefined") {
    return null;
  }
  if (contourWorker) return contourWorker;

  // OffscreenCanvas is required for contour tile decoding inside a Web Worker
  if (typeof OffscreenCanvas === "undefined") {
    workerUnavailable = true;
    return null;
  }

  try {
    const worker = new Worker(
      new URL("../workers/contour.worker.ts", import.meta.url),
      { type: "module" }
    );
    worker.onmessage = (event: MessageEvent<ContourWorkerResponse>) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      entry.cleanupAbort?.();

      if (!msg.ok) {
        const err = new Error(msg.error);
        if (msg.aborted) err.name = "AbortError";
        entry.reject(err);
        return;
      }
      entry.resolve(msg.buffer);
    };
    worker.onerror = (errEvent) => {
      const err = new Error(errEvent.message || "Contour worker error");
      for (const [, req] of pending) {
        req.cleanupAbort?.();
        req.reject(err);
      }
      pending.clear();
    };
    contourWorker = worker;
    return contourWorker;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

function getMainThreadFallbackManager() {
  if (!fallbackManagerPromise) {
    fallbackManagerPromise = import("maplibre-contour").then(({ default: mlcontour }) => {
      const manager = new mlcontour.LocalDemManager({
        demUrlPattern: TERRARIUM_DEM_URL,
        encoding: "terrarium",
        maxzoom: 12,
        cacheSize: 120,
        timeoutMs: 12_000,
      });
      const thresholdZooms = Object.keys(PH_CONTOUR_THRESHOLDS)
        .map((k) => Number(k))
        .sort((a, b) => a - b);

      return {
        async fetchTile(z: number, x: number, y: number, controller: AbortController) {
          let active: [number, number] | null = null;
          for (const tz of thresholdZooms) {
            if (z >= tz) active = PH_CONTOUR_THRESHOLDS[tz];
            else break;
          }
          if (!active) return new ArrayBuffer(0);
          const { arrayBuffer } = await manager.fetchContourTile(
            z,
            x,
            y,
            {
              levels: [active[0], active[1]],
              multiplier: 1,
              overzoom: 1,
              buffer: 1,
              extent: 4096,
              contourLayer: "contours",
              elevationKey: "ele",
              levelKey: "level",
              subsampleBelow: 100,
            },
            controller
          );
          return arrayBuffer;
        },
      };
    });
  }
  return fallbackManagerPromise;
}

function requestContourTileFromWorker(
  z: number,
  x: number,
  y: number,
  signal: AbortSignal
): Promise<ArrayBuffer> {
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }

  const worker = getOrCreateContourWorker();
  if (!worker) {
    return getMainThreadFallbackManager().then((mgr) => {
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort();
      signal.addEventListener("abort", onAbort, { once: true });
      return mgr.fetchTile(z, x, y, ctrl).finally(() => {
        signal.removeEventListener("abort", onAbort);
      });
    });
  }

  const id = nextId++;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const onAbort = () => {
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      worker.postMessage({ type: "abort", id });
      reject(createAbortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    const cleanupAbort = () => signal.removeEventListener("abort", onAbort);

    pending.set(id, { resolve, reject, cleanupAbort });
    worker.postMessage({ type: "tile", id, z, x, y });
  });
}

/**
 * Registers `ph-contour://` without importing `maplibre-contour` into the initial
 * main-thread bundle. The contour Web Worker is spawned lazily only when the user
 * zooms into contour range (z >= 9).
 */
export function registerLazyContourProtocol(maplibregl: typeof MapLibreGL): void {
  if (isRegistered) return;
  isRegistered = true;

  maplibregl.addProtocol(PH_CONTOUR_PROTOCOL, async (params, abortController) => {
    const match = params.url.match(/ph-contour:\/\/(\d+)\/(\d+)\/(\d+)/);
    if (!match) {
      throw new Error(`Invalid ph-contour URL: ${params.url}`);
    }
    const z = Number.parseInt(match[1], 10);
    const x = Number.parseInt(match[2], 10);
    const y = Number.parseInt(match[3], 10);

    const data = await requestContourTileFromWorker(z, x, y, abortController.signal);
    return { data };
  });
}

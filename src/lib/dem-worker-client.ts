import type { DemPointMetrics } from "./dem-math";

type WorkerResult =
  | { kind: "bitmap"; bitmap: ImageBitmap }
  | { kind: "png"; buffer: ArrayBuffer }
  | { kind: "metrics"; metrics: DemPointMetrics };

type WorkerResponseMessage =
  | { id: number; ok: true; kind: "bitmap"; bitmap: ImageBitmap }
  | { id: number; ok: true; kind: "png"; buffer: ArrayBuffer }
  | { id: number; ok: true; kind: "metrics"; metrics: DemPointMetrics }
  | { id: number; ok: false; aborted: boolean; error: string };

interface PendingRequest {
  resolve: (value: WorkerResult) => void;
  reject: (reason: Error) => void;
  cleanupAbort?: () => void;
}

interface WorkerSlot {
  worker: Worker;
  pending: Map<number, PendingRequest>;
}

const WORKER_POOL_SIZE = 2;
let pool: WorkerSlot[] | null = null;
let workerInitFailed = false;
let nextRequestId = 1;

function createAbortError(): Error {
  const err = new Error("Tile request aborted");
  err.name = "AbortError";
  return err;
}

export function isDemWorkerSupported(): boolean {
  return (
    !workerInitFailed &&
    typeof window !== "undefined" &&
    typeof Worker !== "undefined"
  );
}

function getWorkerPool(): WorkerSlot[] | null {
  if (!isDemWorkerSupported()) return null;
  if (pool) return pool;

  try {
    const slots: WorkerSlot[] = [];
    for (let i = 0; i < WORKER_POOL_SIZE; i++) {
      const worker = new Worker(
        new URL("../workers/dem-tile.worker.ts", import.meta.url),
        { type: "module" }
      );
      const pending = new Map<number, PendingRequest>();

      worker.onmessage = (event: MessageEvent<WorkerResponseMessage>) => {
        const msg = event.data;
        const entry = pending.get(msg.id);
        if (!entry) {
          if (msg.ok && msg.kind === "bitmap") {
            msg.bitmap.close();
          }
          return;
        }
        pending.delete(msg.id);
        entry.cleanupAbort?.();

        if (!msg.ok) {
          const err = new Error(msg.error);
          if (msg.aborted) err.name = "AbortError";
          entry.reject(err);
          return;
        }

        if (msg.kind === "bitmap") {
          entry.resolve({ kind: "bitmap", bitmap: msg.bitmap });
        } else if (msg.kind === "png") {
          entry.resolve({ kind: "png", buffer: msg.buffer });
        } else {
          entry.resolve({ kind: "metrics", metrics: msg.metrics });
        }
      };

      worker.onerror = (errEvent) => {
        const err = new Error(errEvent.message || "DEM worker error");
        for (const [, req] of pending) {
          req.cleanupAbort?.();
          req.reject(err);
        }
        pending.clear();
      };

      slots.push({ worker, pending });
    }
    pool = slots;
    return pool;
  } catch {
    workerInitFailed = true;
    return null;
  }
}

/**
 * Deterministic coordinate shard so terrain, hillshade, flood, heat, and point
 * metrics for tile (z, x, y) always hit the same worker's in-memory DEM cache.
 */
function pickWorkerSlot(x: number, y: number): WorkerSlot | null {
  const slots = getWorkerPool();
  if (!slots || slots.length === 0) return null;
  const idx = ((x * 31 + y) >>> 0) % slots.length;
  return slots[idx];
}

function dispatchToWorker(
  x: number,
  y: number,
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<WorkerResult> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  const slot = pickWorkerSlot(x, y);
  if (!slot) {
    return Promise.reject(new Error("DEM worker unavailable"));
  }

  const id = nextRequestId++;

  return new Promise<WorkerResult>((resolve, reject) => {
    let cleanupAbort: (() => void) | undefined;

    if (signal) {
      const onAbort = () => {
        const entry = slot.pending.get(id);
        if (!entry) return;
        slot.pending.delete(id);
        slot.worker.postMessage({ type: "abort", id });
        reject(createAbortError());
      };
      signal.addEventListener("abort", onAbort, { once: true });
      cleanupAbort = () => signal.removeEventListener("abort", onAbort);
    }

    slot.pending.set(id, { resolve, reject, cleanupAbort });
    slot.worker.postMessage({ ...payload, id });
  });
}

export async function requestTerrainTileFromWorker(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ImageBitmap | ArrayBuffer> {
  const res = await dispatchToWorker(x, y, { type: "terrain", z, x, y }, signal);
  if (res.kind === "bitmap") return res.bitmap;
  if (res.kind === "png") return res.buffer;
  throw new Error("Unexpected DEM terrain worker response");
}

export async function requestFloodTileFromWorker(
  mode: "rise" | "susceptibility",
  depthDeci: number,
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ImageBitmap | ArrayBuffer> {
  const res = await dispatchToWorker(
    x,
    y,
    { type: "flood", mode, depthDeci, z, x, y },
    signal
  );
  if (res.kind === "bitmap") return res.bitmap;
  if (res.kind === "png") return res.buffer;
  throw new Error("Unexpected DEM flood worker response");
}

export async function requestHeatTileFromWorker(
  tempDeci: number,
  baseElevM: number,
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal
): Promise<ImageBitmap | ArrayBuffer> {
  const res = await dispatchToWorker(
    x,
    y,
    { type: "heat", tempDeci, baseElevM, z, x, y },
    signal
  );
  if (res.kind === "bitmap") return res.bitmap;
  if (res.kind === "png") return res.buffer;
  throw new Error("Unexpected DEM heat worker response");
}

export async function requestDemSampleFromWorker(
  z: number,
  x: number,
  y: number,
  px: number,
  py: number,
  signal?: AbortSignal
): Promise<DemPointMetrics> {
  const res = await dispatchToWorker(
    x,
    y,
    { type: "sample", z, x, y, px, py },
    signal
  );
  if (res.kind === "metrics") return res.metrics;
  throw new Error("Unexpected DEM sample worker response");
}

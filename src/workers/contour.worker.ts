import mlcontour from "maplibre-contour";
import { PH_CONTOUR_THRESHOLDS, TERRARIUM_DEM_URL } from "../lib/ph-presets";

type ContourWorkerRequest =
  | { type: "tile"; id: number; z: number; x: number; y: number }
  | { type: "abort"; id: number };

type ContourWorkerResponse =
  | { id: number; ok: true; buffer: ArrayBuffer }
  | { id: number; ok: false; aborted: boolean; error: string };

const manager = new mlcontour.LocalDemManager({
  demUrlPattern: TERRARIUM_DEM_URL,
  encoding: "terrarium",
  maxzoom: 12,
  cacheSize: 120,
  timeoutMs: 12_000,
});

const THRESHOLD_ZOOMS = Object.keys(PH_CONTOUR_THRESHOLDS)
  .map((k) => Number(k))
  .sort((a, b) => a - b);

function levelsForZoom(z: number): number[] {
  let active: [number, number] | null = null;
  for (let i = 0; i < THRESHOLD_ZOOMS.length; i++) {
    const tz = THRESHOLD_ZOOMS[i];
    if (z >= tz) {
      active = PH_CONTOUR_THRESHOLDS[tz];
    } else {
      break;
    }
  }
  return active ? [active[0], active[1]] : [];
}

interface ContourWorkerGlobalLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ContourWorkerRequest>) => void) | null;
}
const workerSelf = self as unknown as ContourWorkerGlobalLike;

const activeAborts = new Map<number, AbortController>();

workerSelf.onmessage = (event: MessageEvent<ContourWorkerRequest>) => {
  const msg = event.data;

  if (msg.type === "abort") {
    const ctrl = activeAborts.get(msg.id);
    if (ctrl) {
      ctrl.abort();
      activeAborts.delete(msg.id);
    }
    return;
  }

  const levels = levelsForZoom(msg.z);
  if (levels.length === 0) {
    const empty = new ArrayBuffer(0);
    const resp: ContourWorkerResponse = { id: msg.id, ok: true, buffer: empty };
    workerSelf.postMessage(resp, [empty]);
    return;
  }

  const controller = new AbortController();
  activeAborts.set(msg.id, controller);

  void manager
    .fetchContourTile(
      msg.z,
      msg.x,
      msg.y,
      {
        levels,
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
    )
    .then(({ arrayBuffer }) => {
      if (controller.signal.aborted) {
        const resp: ContourWorkerResponse = {
          id: msg.id,
          ok: false,
          aborted: true,
          error: "Contour tile request aborted",
        };
        workerSelf.postMessage(resp);
        return;
      }
      // Copy slice if backing buffer might be retained by contour cache
      const transferable = arrayBuffer.slice(0);
      const resp: ContourWorkerResponse = { id: msg.id, ok: true, buffer: transferable };
      workerSelf.postMessage(resp, [transferable]);
    })
    .catch((err) => {
      const isAborted =
        controller.signal.aborted || (err instanceof Error && err.name === "AbortError");
      const resp: ContourWorkerResponse = {
        id: msg.id,
        ok: false,
        aborted: isAborted,
        error: err instanceof Error ? err.message : String(err),
      };
      workerSelf.postMessage(resp);
    })
    .finally(() => {
      activeAborts.delete(msg.id);
    });
};

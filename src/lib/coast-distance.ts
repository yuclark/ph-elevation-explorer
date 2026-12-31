import type { ElevationUnit } from "./ph-presets";
import { haversineDistanceKm } from "./geo-math";

export interface CoastlineDataset {
  scale: number;
  rings: number[][];
}

export interface CoastDistanceResult {
  distanceMeters: number;
  bearingDeg: number;
  cardinal: string;
  nearestPoint: [number, number]; // [lng, lat]
  onLand: boolean;
}

interface DecodedRing {
  coords: Float64Array; // flat [lng0, lat0, lng1, lat1, ...]
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
}

interface CoastSpatialIndex {
  rings: DecodedRing[];
  segAx: Float32Array;
  segAy: Float32Array;
  segBx: Float32Array;
  segBy: Float32Array;
  cellSize: number;
  grid: Map<number, number[]>;
  ringGrid: Map<number, number[]>;
  minCellX: number;
  maxCellX: number;
  minCellY: number;
  maxCellY: number;
}

const CELL_SIZE_DEG = 0.25;
const GRID_STRIDE = 4096;
const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.280839895;

let cachedIndex: CoastSpatialIndex | null = null;
let inflightLoad: Promise<CoastSpatialIndex> | null = null;

function cellKey(cx: number, cy: number): number {
  return (cy + 1024) * GRID_STRIDE + (cx + 1024);
}

/**
 * Decode compact delta-encoded coastline rings and build a 0.25° spatial grid
 * over all segments for sub-millisecond nearest-coast queries on mousemove.
 */
export function buildCoastSpatialIndex(dataset: CoastlineDataset): CoastSpatialIndex {
  const scale = dataset.scale || 10000;
  const rings: DecodedRing[] = [];
  let totalSegments = 0;

  for (const encoded of dataset.rings) {
    if (encoded.length < 6) continue;
    const count = Math.floor(encoded.length / 2);
    const coords = new Float64Array(count * 2);

    let ix = encoded[0];
    let iy = encoded[1];
    let minLng = ix / scale;
    let maxLng = minLng;
    let minLat = iy / scale;
    let maxLat = minLat;
    coords[0] = minLng;
    coords[1] = minLat;

    for (let i = 1; i < count; i++) {
      ix += encoded[i * 2];
      iy += encoded[i * 2 + 1];
      const lng = ix / scale;
      const lat = iy / scale;
      coords[i * 2] = lng;
      coords[i * 2 + 1] = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }

    rings.push({ coords, minLng, maxLng, minLat, maxLat });
    totalSegments += count - 1;
  }

  const segAx = new Float32Array(totalSegments);
  const segAy = new Float32Array(totalSegments);
  const segBx = new Float32Array(totalSegments);
  const segBy = new Float32Array(totalSegments);
  const grid = new Map<number, number[]>();
  const ringGrid = new Map<number, number[]>();

  let segIdx = 0;
  let minCellX = Infinity;
  let maxCellX = -Infinity;
  let minCellY = Infinity;
  let maxCellY = -Infinity;

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    const rx0 = Math.floor(ring.minLng / CELL_SIZE_DEG);
    const rx1 = Math.floor(ring.maxLng / CELL_SIZE_DEG);
    const ry0 = Math.floor(ring.minLat / CELL_SIZE_DEG);
    const ry1 = Math.floor(ring.maxLat / CELL_SIZE_DEG);
    for (let cy = ry0; cy <= ry1; cy++) {
      for (let cx = rx0; cx <= rx1; cx++) {
        const key = cellKey(cx, cy);
        let rBucket = ringGrid.get(key);
        if (!rBucket) {
          rBucket = [];
          ringGrid.set(key, rBucket);
        }
        rBucket.push(rIdx);
      }
    }

    const c = ring.coords;
    const count = c.length / 2;
    for (let i = 0; i < count - 1; i++) {
      const ax = c[i * 2];
      const ay = c[i * 2 + 1];
      const bx = c[(i + 1) * 2];
      const by = c[(i + 1) * 2 + 1];

      segAx[segIdx] = ax;
      segAy[segIdx] = ay;
      segBx[segIdx] = bx;
      segBy[segIdx] = by;

      const x0 = Math.floor(Math.min(ax, bx) / CELL_SIZE_DEG);
      const x1 = Math.floor(Math.max(ax, bx) / CELL_SIZE_DEG);
      const y0 = Math.floor(Math.min(ay, by) / CELL_SIZE_DEG);
      const y1 = Math.floor(Math.max(ay, by) / CELL_SIZE_DEG);

      if (x0 < minCellX) minCellX = x0;
      if (x1 > maxCellX) maxCellX = x1;
      if (y0 < minCellY) minCellY = y0;
      if (y1 > maxCellY) maxCellY = y1;

      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const key = cellKey(cx, cy);
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(segIdx);
        }
      }

      segIdx++;
    }
  }

  return {
    rings,
    segAx,
    segAy,
    segBx,
    segBy,
    cellSize: CELL_SIZE_DEG,
    grid,
    ringGrid,
    minCellX,
    maxCellX,
    minCellY,
    maxCellY,
  };
}

export async function loadPhilippineCoastlineIndex(): Promise<CoastSpatialIndex> {
  if (cachedIndex) return cachedIndex;
  if (inflightLoad) return inflightLoad;

  inflightLoad = fetch("/data/ph-coastline.json")
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to load coastline dataset (${res.status})`);
      }
      const dataset = (await res.json()) as CoastlineDataset;
      cachedIndex = buildCoastSpatialIndex(dataset);
      return cachedIndex;
    })
    .finally(() => {
      inflightLoad = null;
    });

  return inflightLoad;
}

export function getLoadedCoastlineIndex(): CoastSpatialIndex | null {
  return cachedIndex;
}

/** Reuse the spatial index when vector basemap tiles are unavailable offline. */
export async function offlineLand(): Promise<GeoJSON.MultiPolygon> {
  const { rings } = await loadPhilippineCoastlineIndex();
  return {
    type: "MultiPolygon",
    coordinates: rings.map(({ coords }) => {
      const ring: number[][] = [];
      for (let i = 0; i < coords.length; i += 2) ring.push([coords[i], coords[i + 1]]);
      ring.push(ring[0]);
      return [ring];
    }),
  };
}

function isPointInRing(lng: number, lat: number, ring: DecodedRing): boolean {
  if (
    lng < ring.minLng ||
    lng > ring.maxLng ||
    lat < ring.minLat ||
    lat > ring.maxLat
  ) {
    return false;
  }

  const c = ring.coords;
  const n = c.length / 2;
  let inside = false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = c[i * 2];
    const yi = c[i * 2 + 1];
    const xj = c[j * 2];
    const yj = c[j * 2 + 1];

    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }

  return inside;
}

function isPointOnLand(
  lng: number,
  lat: number,
  index: CoastSpatialIndex,
  cx0: number,
  cy0: number
): boolean {
  const candidates = index.ringGrid.get(cellKey(cx0, cy0));
  if (!candidates) return false;
  for (let i = 0; i < candidates.length; i++) {
    if (isPointInRing(lng, lat, index.rings[candidates[i]])) {
      return true;
    }
  }
  return false;
}

function computeBearingDeg(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number
): number {
  const toRad = Math.PI / 180;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const dLam = (lng2 - lng1) * toRad;
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/**
 * Query exact distance (meters), compass direction, and land/sea classification
 * to the nearest Philippine ocean coastline using expanding grid-ring pruning.
 */
export function queryNearestCoastDistance(
  index: CoastSpatialIndex,
  lng: number,
  lat: number
): CoastDistanceResult | null {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;

  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const cx0 = Math.floor(lng / index.cellSize);
  const cy0 = Math.floor(lat / index.cellSize);

  const maxRadius = Math.max(
    Math.abs(cx0 - index.minCellX),
    Math.abs(cx0 - index.maxCellX),
    Math.abs(cy0 - index.minCellY),
    Math.abs(cy0 - index.maxCellY),
    1
  );

  let bestDistDegSq = Infinity;
  let bestLng = lng;
  let bestLat = lat;

  const inspectCell = (cx: number, cy: number) => {
    const bucket = index.grid.get(cellKey(cx, cy));
    if (!bucket) return;

    for (let k = 0; k < bucket.length; k++) {
      const s = bucket[k];
      const ax = index.segAx[s];
      const ay = index.segAy[s];
      const bx = index.segBx[s];
      const by = index.segBy[s];

      // Project point onto segment in locally isotropic scaled coordinates
      const dx = (bx - ax) * cosLat;
      const dy = by - ay;
      const px = (lng - ax) * cosLat;
      const py = lat - ay;

      const lenSq = dx * dx + dy * dy;
      let t = lenSq > 0 ? (px * dx + py * dy) / lenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;

      const qx = ax + t * (bx - ax);
      const qy = ay + t * (by - ay);
      const ex = (lng - qx) * cosLat;
      const ey = lat - qy;
      const dSq = ex * ex + ey * ey;

      if (dSq < bestDistDegSq) {
        bestDistDegSq = dSq;
        bestLng = qx;
        bestLat = qy;
      }
    }
  };

  for (let r = 0; r <= maxRadius; r++) {
    // Once the closest found segment is strictly closer than any cell in ring r,
    // no further ring can possibly improve on it.
    if (r > 0 && Number.isFinite(bestDistDegSq)) {
      const minRingDistDeg = (r - 1) * index.cellSize * cosLat;
      if (bestDistDegSq <= minRingDistDeg * minRingDistDeg) {
        break;
      }
    }

    if (r === 0) {
      inspectCell(cx0, cy0);
    } else {
      for (let dx = -r; dx <= r; dx++) {
        inspectCell(cx0 + dx, cy0 - r);
        inspectCell(cx0 + dx, cy0 + r);
      }
      for (let dy = -r + 1; dy <= r - 1; dy++) {
        inspectCell(cx0 - r, cy0 + dy);
        inspectCell(cx0 + r, cy0 + dy);
      }
    }
  }

  if (!Number.isFinite(bestDistDegSq)) return null;

  const distanceMeters = Math.round(
    haversineDistanceKm(lng, lat, bestLng, bestLat) * 1000
  );
  const bearingDeg = computeBearingDeg(lng, lat, bestLng, bestLat);
  const cardinal = CARDINALS[Math.round(bearingDeg / 45) % 8];
  const onLand = isPointOnLand(lng, lat, index, cx0, cy0);

  return {
    distanceMeters,
    bearingDeg,
    cardinal,
    nearestPoint: [bestLng, bestLat],
    onLand,
  };
}

export function formatCoastDistance(
  distanceMeters: number,
  unit: ElevationUnit
): string {
  const clamped = Math.max(0, distanceMeters);
  if (unit === "ft") {
    const miles = clamped / METERS_PER_MILE;
    if (miles < 0.25) {
      return `${Math.round(clamped * FEET_PER_METER).toLocaleString("en-US")}ft`;
    }
    return `${miles < 10 ? miles.toFixed(1) : Math.round(miles).toLocaleString("en-US")}mi`;
  }

  if (clamped < 1000) {
    return `${Math.round(clamped)}m`;
  }
  const km = clamped / 1000;
  return `${km < 100 ? km.toFixed(1) : Math.round(km).toLocaleString("en-US")}km`;
}

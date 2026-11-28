import type { Map as MapLibreMap } from "maplibre-gl";
import type { Feature, FeatureCollection, Point } from "geojson";
import { formatElevation, PH_MAX_BOUNDS } from "./ph-presets";

export interface SpotElevationProperties {
  elevationMeters: number;
  labelM: string;
  labelFt: string;
  rank: number;
}

export type SpotElevationCollection = FeatureCollection<Point, SpotElevationProperties>;

export const EMPTY_SPOT_COLLECTION: SpotElevationCollection = {
  type: "FeatureCollection",
  features: [],
};

const GRID_SIZE = 6;
const MIN_LAND_ELEVATION_METERS = 8;
const MIN_SPOT_ZOOM = 11;
const MIN_PIXEL_SEPARATION = 92;
const MAX_SPOT_BADGES = 10;

interface GridSample {
  row: number;
  col: number;
  px: number;
  py: number;
  lng: number;
  lat: number;
  elevationMeters: number;
}

/**
 * Query true elevation in meters above sea level at a coordinate.
 * MapLibre GL JS multiplies `queryTerrainElevation()` by the active terrain exaggeration,
 * so we normalize by the current exaggeration factor.
 */
export function queryTrueElevationMeters(
  map: MapLibreMap,
  lngLat: [number, number] | { lng: number; lat: number }
): number | null {
  const terrain = map.getTerrain();
  if (!terrain) return null;

  const raw = map.queryTerrainElevation(lngLat);
  if (raw === null || !Number.isFinite(raw)) return null;

  const exaggeration = terrain.exaggeration ?? 1;
  const trueMeters = exaggeration > 0 ? raw / exaggeration : raw;
  return Number.isFinite(trueMeters) ? trueMeters : null;
}

/**
 * Sample a 6x6 screen-space grid across the visible viewport at zoom >= 11,
 * filter out ocean/0m points, detect local high points, and build a GeoJSON
 * FeatureCollection for crisp spot-elevation badges.
 */
export function sampleViewportSpotElevations(map: MapLibreMap): SpotElevationCollection {
  if (map.getZoom() < MIN_SPOT_ZOOM || !map.getTerrain()) {
    return EMPTY_SPOT_COLLECTION;
  }

  const canvas = map.getCanvas();
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width <= 0 || height <= 0) {
    return EMPTY_SPOT_COLLECTION;
  }

  // Keep a comfortable margin away from UI chrome and canvas edges (responsive for mobile)
  const isCompact = width < 640;
  const padX = isCompact ? Math.max(26, width * 0.08) : Math.max(56, width * 0.11);
  const padTop = isCompact ? Math.max(112, height * 0.16) : Math.max(92, height * 0.15);
  const padBottom = isCompact ? Math.max(138, height * 0.2) : Math.max(96, height * 0.16);
  const usableW = Math.max(10, width - padX * 2);
  const usableH = Math.max(10, height - padTop - padBottom);
  const minPixelSep = isCompact ? 74 : MIN_PIXEL_SEPARATION;
  const maxBadges = isCompact ? 6 : MAX_SPOT_BADGES;

  const grid: (GridSample | null)[][] = Array.from({ length: GRID_SIZE }, () =>
    Array<GridSample | null>(GRID_SIZE).fill(null)
  );

  const allLandSamples: GridSample[] = [];

  for (let row = 0; row < GRID_SIZE; row++) {
    const py = padTop + (usableH * row) / (GRID_SIZE - 1);
    for (let col = 0; col < GRID_SIZE; col++) {
      const px = padX + (usableW * col) / (GRID_SIZE - 1);

      let lngLat;
      try {
        lngLat = map.unproject([px, py]);
      } catch {
        continue;
      }

      if (
        !lngLat ||
        !Number.isFinite(lngLat.lng) ||
        !Number.isFinite(lngLat.lat) ||
        lngLat.lng < PH_MAX_BOUNDS[0][0] ||
        lngLat.lng > PH_MAX_BOUNDS[1][0] ||
        lngLat.lat < PH_MAX_BOUNDS[0][1] ||
        lngLat.lat > PH_MAX_BOUNDS[1][1]
      ) {
        continue;
      }

      const elevationMeters = queryTrueElevationMeters(map, lngLat);
      if (elevationMeters === null || elevationMeters < MIN_LAND_ELEVATION_METERS) {
        continue;
      }

      const sample: GridSample = {
        row,
        col,
        px,
        py,
        lng: lngLat.lng,
        lat: lngLat.lat,
        elevationMeters,
      };
      grid[row][col] = sample;
      allLandSamples.push(sample);
    }
  }

  if (allLandSamples.length === 0) {
    return EMPTY_SPOT_COLLECTION;
  }

  // Detect 8-connected local high points on the 6x6 terrain grid
  const localPeaks: GridSample[] = [];

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = grid[r][c];
      if (!cell) continue;

      let isLocalMax = true;
      let neighborCount = 0;
      let strictlyHigherThanAny = false;

      for (let dr = -1; dr <= 1 && isLocalMax; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
          const neighbor = grid[nr][nc];
          if (!neighbor) continue;
          neighborCount++;
          if (neighbor.elevationMeters > cell.elevationMeters) {
            isLocalMax = false;
            break;
          }
          if (cell.elevationMeters > neighbor.elevationMeters + 2) {
            strictlyHigherThanAny = true;
          }
        }
      }

      if (isLocalMax && (neighborCount === 0 || strictlyHigherThanAny)) {
        localPeaks.push(cell);
      }
    }
  }

  // Fallback to the highest sampled point if viewport is a uniform slope with no strict interior peak
  if (localPeaks.length === 0) {
    const highest = allLandSamples.reduce((best, cur) =>
      cur.elevationMeters > best.elevationMeters ? cur : best
    );
    localPeaks.push(highest);
  }

  // Prioritize tallest peaks and thin out badges that would visually overlap
  localPeaks.sort((a, b) => b.elevationMeters - a.elevationMeters);

  const selected: GridSample[] = [];
  const minSepSq = minPixelSep * minPixelSep;

  for (const candidate of localPeaks) {
    if (selected.length >= maxBadges) break;
    const tooClose = selected.some((existing) => {
      const dx = existing.px - candidate.px;
      const dy = existing.py - candidate.py;
      return dx * dx + dy * dy < minSepSq;
    });
    if (!tooClose) {
      selected.push(candidate);
    }
  }

  const features: Feature<Point, SpotElevationProperties>[] = selected.map((pt, index) => {
    const rounded = Math.round(pt.elevationMeters);
    return {
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [pt.lng, pt.lat],
      },
      properties: {
        elevationMeters: rounded,
        labelM: `▲ ${formatElevation(rounded, "m")}`,
        labelFt: `▲ ${formatElevation(rounded, "ft")}`,
        rank: index + 1,
      },
    };
  });

  return {
    type: "FeatureCollection",
    features,
  };
}

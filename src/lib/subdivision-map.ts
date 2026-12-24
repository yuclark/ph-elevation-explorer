import type {
  Feature,
  FeatureCollection,
  LineString,
  MultiPolygon,
  Point,
  Polygon,
  Position,
} from "geojson";
import type { PlaceTier } from "./place-boundaries";
import { isPointInGeometry } from "./psgc-boundaries";

/**
 * Soft cartographic pastel palette modeled after classic Philippine political subdivision maps
 * (lavender, peach-rose, periwinkle blue, butter yellow, sage green, warm sand + backups).
 */
export const SUBDIVISION_PASTEL_PALETTE = [
  "#d8cae4", // Soft lavender
  "#ebcabf", // Soft peach-rose
  "#cedcf0", // Soft periwinkle blue
  "#fbf4a6", // Soft butter yellow
  "#cfe3b6", // Soft sage green
  "#f2dcab", // Soft warm sand
  "#c6e3de", // Soft mint aqua (high-degree fallback)
  "#e4d1dc", // Soft dusty mauve (high-degree fallback)
] as const;

/** Neutral cartographic stone for special non-barangay enclaves & unsubdivided parent areas */
export const SUBDIVISION_NEUTRAL_AREA_COLOR = "#d3d5d6";

export type SubdivisionViewMode = "standard" | "districts";

export type DistrictSchemeKind =
  | "congressional"
  | "provincial-board"
  | "ncr"
  | "submun"
  | "city-legislative"
  | "city-admin"
  | "city-council";

export interface DistrictEntry {
  id: string;
  name: string;
  tag: string;
  independentCity?: boolean;
  muniCodes: string[];
}

export interface ProvinceDistrictsRecord {
  name: string;
  kind: "congressional" | "provincial-board";
  districts: DistrictEntry[];
}

export interface CityDistrictEntry {
  id: string;
  name: string;
  tag: string;
  barangayCodes: string[];
}

export interface CityDistrictsRecord {
  name: string;
  kind: "city-legislative" | "city-admin" | "city-council";
  districts: CityDistrictEntry[];
}

export interface PhilippineDistrictsIndex {
  version: string;
  provinces: Record<string, ProvinceDistrictsRecord>;
  cities?: Record<string, CityDistrictsRecord>;
}

export interface SubdivisionPolygonUnit {
  /** Unique feature/item code (e.g. PSGC municity/barangay/province code) */
  code: string;
  /** Group code used for coloring & clicking (equals `code` in standard mode, or `district.id` in districts mode) */
  groupCode: string;
  /** Display name of the individual polygon */
  name: string;
  /** Display name of the group (e.g. "1st District" or the city/municipality/barangay name) */
  groupName: string;
  /** Compact uppercase label rendered on the map */
  mapLabel: string;
  tier: PlaceTier;
  geometry: Polygon | MultiPolygon;
  /** Individual area 2024 PSA population (e.g. barangay or city/municipality total) */
  population?: number | null;
  /** Group total 2024 PSA population (e.g. district sum in districts mode) */
  groupPopulation?: number | null;
  /** Optional parent subtitle (e.g. city/municipality name when showing barangays inside a provincial district) */
  parentLabel?: string;
  /** True for special non-barangay enclaves (e.g. Manila North Cemetery, Tutuban Mall) */
  isSpecialArea?: boolean;
}

export interface SubdivisionFillProperties {
  code: string;
  groupCode: string;
  name: string;
  groupName: string;
  tier: PlaceTier;
  color: string;
  isDistrict: boolean;
  isSpecialArea?: boolean;
  parentLabel?: string;
  population?: number;
  groupPopulation?: number;
}

export interface SubdivisionBorderProperties {
  groupCode: string;
}

export interface SubdivisionLabelProperties {
  code: string;
  groupCode: string;
  name: string;
  label: string;
  tier: PlaceTier;
  isDistrict: boolean;
  isSpecialArea?: boolean;
}

export type SubdivisionFillCollection = FeatureCollection<
  Polygon | MultiPolygon,
  SubdivisionFillProperties
>;

export type SubdivisionBorderCollection = FeatureCollection<
  LineString,
  SubdivisionBorderProperties
>;

export type SubdivisionLabelCollection = FeatureCollection<
  Point,
  SubdivisionLabelProperties
>;

export interface BuiltSubdivisionOverlay {
  fills: SubdivisionFillCollection;
  outerBorders: SubdivisionBorderCollection;
  internalBorders: SubdivisionBorderCollection;
  labels: SubdivisionLabelCollection;
  colorByGroupCode: Record<string, string>;
}

export const EMPTY_SUBDIVISION_FILLS: SubdivisionFillCollection = {
  type: "FeatureCollection",
  features: [],
};

export const EMPTY_SUBDIVISION_BORDERS: SubdivisionBorderCollection = {
  type: "FeatureCollection",
  features: [],
};

export const EMPTY_SUBDIVISION_LABELS: SubdivisionLabelCollection = {
  type: "FeatureCollection",
  features: [],
};

export const EMPTY_SUBDIVISION_OVERLAY: BuiltSubdivisionOverlay = {
  fills: EMPTY_SUBDIVISION_FILLS,
  outerBorders: EMPTY_SUBDIVISION_BORDERS,
  internalBorders: EMPTY_SUBDIVISION_BORDERS,
  labels: EMPTY_SUBDIVISION_LABELS,
  colorByGroupCode: {},
};

/**
 * Format concise uppercase-ready map labels inside colored polygons
 * (e.g. "Gredu (Pob.)" -> "Gredu", while "Poblacion" stays "Poblacion").
 */
export function formatSubdivisionMapLabel(name: string): string {
  const trimmed = name.trim();
  const stripped = trimmed.replace(/\s*\((?:pob\.?|poblacion)\)\s*$/i, "").trim();
  return stripped.length > 0 ? stripped : trimmed;
}

function quantizeCoord(val: number, scale = 10_000): number {
  return Math.round(val * scale);
}

function vertexKey(pt: Position, scale = 10_000): string {
  return `${quantizeCoord(pt[0], scale)},${quantizeCoord(pt[1], scale)}`;
}

function iterateOuterRings(
  geometry: Polygon | MultiPolygon,
  visitor: (ring: Position[]) => void
): void {
  if (geometry.type === "Polygon") {
    if (geometry.coordinates[0]) visitor(geometry.coordinates[0]);
    return;
  }
  for (const poly of geometry.coordinates) {
    if (poly[0]) visitor(poly[0]);
  }
}

function iterateAllRings(
  geometry: Polygon | MultiPolygon,
  visitor: (ring: Position[]) => void
): void {
  if (geometry.type === "Polygon") {
    for (const ring of geometry.coordinates) visitor(ring);
    return;
  }
  for (const poly of geometry.coordinates) {
    for (const ring of poly) visitor(ring);
  }
}

function ringAreaAbs(ring: Position[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(area) * 0.5;
}

function pointToRingEdgeDistSq(lng: number, lat: number, ring: Position[]): number {
  let minDistSq = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0];
    const ay = ring[j][1];
    const bx = ring[i][0];
    const by = ring[i][1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, ((lng - ax) * dx + (lat - ay) * dy) / lenSq));
    }
    const px = ax + t * dx;
    const py = ay + t * dy;
    const ex = lng - px;
    const ey = lat - py;
    const dSq = ex * ex + ey * ey;
    if (dSq < minDistSq) minDistSq = dSq;
  }
  return minDistSq;
}

/**
 * Compute a centered interior visual anchor for a polygon (approximating pole of inaccessibility)
 * so labels sit squarely in the widest interior space of concave or irregular subdivisions.
 */
export function computeVisualLabelPoint(
  geometry: Polygon | MultiPolygon
): { point: [number, number]; area: number } {
  let largestRing: Position[] = [];
  let largestArea = -1;

  iterateOuterRings(geometry, (ring) => {
    if (ring.length < 3) return;
    const area = ringAreaAbs(ring);
    if (area > largestArea) {
      largestArea = area;
      largestRing = ring;
    }
  });

  if (largestRing.length < 3) {
    return { point: [122.5, 12.8], area: 0 };
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let sumLng = 0;
  let sumLat = 0;
  let count = 0;

  for (const pt of largestRing) {
    const lng = pt[0];
    const lat = pt[1];
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    sumLng += lng;
    sumLat += lat;
    count++;
  }

  if (!Number.isFinite(minLng) || count === 0) {
    return { point: [122.5, 12.8], area: 0 };
  }

  const cx = (minLng + maxLng) / 2;
  const cy = (minLat + maxLat) / 2;
  const width = maxLng - minLng;
  const height = maxLat - minLat;

  // Sample a 7x7 interior grid + bbox center and choose the interior point with the largest
  // clearance from the polygon boundary (tie-breaking toward visual center).
  let bestPt: [number, number] | null = null;
  let bestScore = -Infinity;

  const evaluate = (lng: number, lat: number) => {
    if (!isPointInGeometry(lng, lat, geometry)) return;
    const clearance = Math.sqrt(pointToRingEdgeDistSq(lng, lat, largestRing));
    const normDx = width > 0 ? (lng - cx) / width : 0;
    const normDy = height > 0 ? (lat - cy) / height : 0;
    const centerBias = 1 - Math.hypot(normDx, normDy) * 0.25;
    const score = clearance * centerBias;
    if (score > bestScore) {
      bestScore = score;
      bestPt = [lng, lat];
    }
  };

  evaluate(cx, cy);
  for (let row = 1; row <= 7; row++) {
    const lat = minLat + (height * row) / 8;
    for (let col = 1; col <= 7; col++) {
      const lng = minLng + (width * col) / 8;
      evaluate(lng, lat);
    }
  }

  if (bestPt) {
    return { point: bestPt, area: largestArea };
  }
  return { point: [sumLng / count, sumLat / count], area: largestArea };
}

/**
 * Build a topological adjacency graph between polygon groups using quantized shared vertices,
 * then assign soft pastel colors via DSATUR greedy graph coloring so touching polygons
 * never share the same color.
 */
export function assignNonAdjacentColors(
  units: ReadonlyArray<{ groupCode: string; geometry: Polygon | MultiPolygon }>,
  palette: ReadonlyArray<string> = SUBDIVISION_PASTEL_PALETTE
): Record<string, string> {
  const groupIds = Array.from(new Set(units.map((u) => u.groupCode))).sort();
  const adjacency = new Map<string, Set<string>>();
  for (const id of groupIds) {
    adjacency.set(id, new Set());
  }

  // Index quantized vertices (4 decimal places ~ 11 m) to detect shared polygon borders
  const groupsAtVertex = new Map<string, Set<string>>();
  for (const unit of units) {
    iterateOuterRings(unit.geometry, (ring) => {
      for (let i = 0; i < ring.length; i++) {
        const key = vertexKey(ring[i], 10_000);
        let set = groupsAtVertex.get(key);
        if (!set) {
          set = new Set();
          groupsAtVertex.set(key, set);
        }
        set.add(unit.groupCode);
      }
    });
  }

  for (const touching of groupsAtVertex.values()) {
    if (touching.size < 2) continue;
    const arr = Array.from(touching);
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      const setA = adjacency.get(a);
      if (!setA) continue;
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        setA.add(b);
        adjacency.get(b)?.add(a);
      }
    }
  }

  // DSATUR coloring: always color the uncolored node with highest saturation (most distinct neighbor colors)
  const colorIdxByGroup = new Map<string, number>();
  const neighborColorsByGroup = new Map<string, Set<number>>();
  for (const id of groupIds) {
    neighborColorsByGroup.set(id, new Set());
  }

  // Balance palette usage so maps look evenly varied rather than heavily skewed to the first 3 colors
  const colorUsage = new Array<number>(palette.length).fill(0);

  for (let step = 0; step < groupIds.length; step++) {
    let bestId = "";
    let bestSat = -1;
    let bestDeg = -1;

    for (const id of groupIds) {
      if (colorIdxByGroup.has(id)) continue;
      const sat = neighborColorsByGroup.get(id)?.size ?? 0;
      const deg = adjacency.get(id)?.size ?? 0;
      if (
        sat > bestSat ||
        (sat === bestSat && deg > bestDeg) ||
        (sat === bestSat && deg === bestDeg && id < bestId)
      ) {
        bestId = id;
        bestSat = sat;
        bestDeg = deg;
      }
    }

    if (!bestId) break;

    const usedByNeighbors = neighborColorsByGroup.get(bestId) ?? new Set<number>();
    // Prefer the least-used color among the primary 6 pastel colors that isn't used by any neighbor
    const primaryLimit = Math.min(6, palette.length);
    let chosenIdx = -1;
    let lowestUsage = Infinity;

    for (let c = 0; c < primaryLimit; c++) {
      if (usedByNeighbors.has(c)) continue;
      if (colorUsage[c] < lowestUsage) {
        lowestUsage = colorUsage[c];
        chosenIdx = c;
      }
    }

    if (chosenIdx === -1) {
      for (let c = primaryLimit; c < palette.length; c++) {
        if (!usedByNeighbors.has(c)) {
          chosenIdx = c;
          break;
        }
      }
    }

    if (chosenIdx === -1) {
      chosenIdx = step % palette.length;
    }

    colorIdxByGroup.set(bestId, chosenIdx);
    colorUsage[chosenIdx]++;

    const neighbors = adjacency.get(bestId);
    if (neighbors) {
      for (const nb of neighbors) {
        neighborColorsByGroup.get(nb)?.add(chosenIdx);
      }
    }
  }

  const result: Record<string, string> = {};
  for (const id of groupIds) {
    const idx = colorIdxByGroup.get(id) ?? 0;
    result[id] = palette[idx % palette.length];
  }
  return result;
}

/**
 * Chain consecutive line segments into continuous LineString features for crisp,
 * low-overhead MapLibre stroke rendering.
 */
function flushLineRuns(
  runs: Position[][],
  groupCode: string,
  out: Feature<LineString, SubdivisionBorderProperties>[]
): void {
  for (const coords of runs) {
    if (coords.length < 2) continue;
    out.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: coords,
      },
      properties: { groupCode },
    });
  }
}

function buildBordersFromUnits(
  units: ReadonlyArray<SubdivisionPolygonUnit>,
  isDistrictMode: boolean
): {
  outerBorders: SubdivisionBorderCollection;
  internalBorders: SubdivisionBorderCollection;
} {
  const outerFeatures: Feature<LineString, SubdivisionBorderProperties>[] = [];
  const internalFeatures: Feature<LineString, SubdivisionBorderProperties>[] = [];

  if (!isDistrictMode) {
    // Standard mode: draw every polygon's clean rings directly on outerBorders
    for (const unit of units) {
      iterateAllRings(unit.geometry, (ring) => {
        if (ring.length < 2) return;
        outerFeatures.push({
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: ring,
          },
          properties: { groupCode: unit.groupCode },
        });
      });
    }
    return {
      outerBorders: { type: "FeatureCollection", features: outerFeatures },
      internalBorders: EMPTY_SUBDIVISION_BORDERS,
    };
  }

  // District mode: separate edges shared within the SAME district (internal town lines)
  // from outer district perimeter edges (coastline or inter-district boundaries).
  const segmentOwnerMap = new Map<string, Set<string>>();

  const makeEdgeKey = (a: Position, b: Position): string => {
    const ka = vertexKey(a, 10_000);
    const kb = vertexKey(b, 10_000);
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };

  // Count how many distinct units within the same group share each edge
  const sameGroupEdgeCount = new Map<string, number>();

  for (const unit of units) {
    const seenInUnit = new Set<string>();
    iterateAllRings(unit.geometry, (ring) => {
      for (let i = 0; i < ring.length - 1; i++) {
        const key = makeEdgeKey(ring[i], ring[i + 1]);
        if (seenInUnit.has(key)) continue;
        seenInUnit.add(key);

        let owners = segmentOwnerMap.get(key);
        if (!owners) {
          owners = new Set();
          segmentOwnerMap.set(key, owners);
        }
        owners.add(unit.groupCode);

        const groupEdgeKey = `${unit.groupCode}::${key}`;
        sameGroupEdgeCount.set(groupEdgeKey, (sameGroupEdgeCount.get(groupEdgeKey) ?? 0) + 1);
      }
    });
  }

  const emittedInternal = new Set<string>();
  const emittedOuter = new Set<string>();

  for (const unit of units) {
    const outerRuns: Position[][] = [];
    const internalRuns: Position[][] = [];

    iterateAllRings(unit.geometry, (ring) => {
      let curOuter: Position[] = [];
      let curInternal: Position[] = [];

      for (let i = 0; i < ring.length - 1; i++) {
        const p1 = ring[i];
        const p2 = ring[i + 1];
        const edgeKey = makeEdgeKey(p1, p2);
        const groupEdgeKey = `${unit.groupCode}::${edgeKey}`;
        const owners = segmentOwnerMap.get(edgeKey);
        const isInternalSameDistrict =
          (sameGroupEdgeCount.get(groupEdgeKey) ?? 0) >= 2 &&
          owners !== undefined &&
          owners.size === 1;

        if (isInternalSameDistrict) {
          if (curOuter.length >= 2) {
            outerRuns.push(curOuter);
          }
          curOuter = [];

          if (!emittedInternal.has(edgeKey)) {
            emittedInternal.add(edgeKey);
            if (curInternal.length === 0) {
              curInternal.push(p1, p2);
            } else {
              curInternal.push(p2);
            }
          } else {
            if (curInternal.length >= 2) internalRuns.push(curInternal);
            curInternal = [];
          }
        } else {
          if (curInternal.length >= 2) {
            internalRuns.push(curInternal);
          }
          curInternal = [];

          if (!emittedOuter.has(edgeKey)) {
            emittedOuter.add(edgeKey);
            if (curOuter.length === 0) {
              curOuter.push(p1, p2);
            } else {
              curOuter.push(p2);
            }
          } else {
            if (curOuter.length >= 2) outerRuns.push(curOuter);
            curOuter = [];
          }
        }
      }

      if (curOuter.length >= 2) outerRuns.push(curOuter);
      if (curInternal.length >= 2) internalRuns.push(curInternal);
    });

    flushLineRuns(outerRuns, unit.groupCode, outerFeatures);
    flushLineRuns(internalRuns, unit.groupCode, internalFeatures);
  }

  return {
    outerBorders: { type: "FeatureCollection", features: outerFeatures },
    internalBorders: { type: "FeatureCollection", features: internalFeatures },
  };
}

/**
 * Build the complete pastel-colored political subdivision overlay (fills, borders, labels,
 * and swatch colors) for a province, city/municipality, or region.
 */
export function buildSubdivisionOverlay(
  units: ReadonlyArray<SubdivisionPolygonUnit>,
  options: { isDistrictMode: boolean; dissolveInternalBorders?: boolean }
): BuiltSubdivisionOverlay {
  if (units.length === 0) {
    return EMPTY_SUBDIVISION_OVERLAY;
  }

  const dissolveInternal = options.dissolveInternalBorders ?? options.isDistrictMode;
  const colorableUnits = units.filter((u) => !u.isSpecialArea);
  const colorByGroupCode = assignNonAdjacentColors(colorableUnits);
  for (const unit of units) {
    if (unit.isSpecialArea) {
      colorByGroupCode[unit.groupCode] = SUBDIVISION_NEUTRAL_AREA_COLOR;
    }
  }
  const { outerBorders, internalBorders } = buildBordersFromUnits(
    units,
    dissolveInternal
  );

  const fillFeatures: Feature<Polygon | MultiPolygon, SubdivisionFillProperties>[] = [];
  const bestLabelByGroup = new Map<
    string,
    {
      code: string;
      groupCode: string;
      name: string;
      label: string;
      tier: PlaceTier;
      point: [number, number];
      area: number;
      isSpecialArea: boolean;
    }
  >();

  for (const unit of units) {
    const isSpecial = Boolean(unit.isSpecialArea);
    const color = isSpecial
      ? SUBDIVISION_NEUTRAL_AREA_COLOR
      : colorByGroupCode[unit.groupCode] ?? SUBDIVISION_PASTEL_PALETTE[0];
    const props: SubdivisionFillProperties = {
      code: unit.code,
      groupCode: unit.groupCode,
      name: unit.name,
      groupName: unit.groupName,
      tier: unit.tier,
      color,
      isDistrict: options.isDistrictMode && !isSpecial,
      isSpecialArea: isSpecial,
    };
    if (unit.parentLabel) {
      props.parentLabel = unit.parentLabel;
    }
    if (typeof unit.population === "number" && Number.isFinite(unit.population)) {
      props.population = Math.round(unit.population);
    }
    if (
      typeof unit.groupPopulation === "number" &&
      Number.isFinite(unit.groupPopulation)
    ) {
      props.groupPopulation = Math.round(unit.groupPopulation);
    }

    fillFeatures.push({
      type: "Feature",
      geometry: unit.geometry,
      properties: props,
    });

    const { point, area } = computeVisualLabelPoint(unit.geometry);
    const existing = bestLabelByGroup.get(unit.groupCode);
    if (!existing || area > existing.area) {
      bestLabelByGroup.set(unit.groupCode, {
        code: options.isDistrictMode && !isSpecial ? unit.groupCode : unit.code,
        groupCode: unit.groupCode,
        name: unit.groupName,
        label: unit.mapLabel,
        tier: unit.tier,
        point,
        area,
        isSpecialArea: isSpecial,
      });
    }
  }

  const labelFeatures: Feature<Point, SubdivisionLabelProperties>[] = [];
  for (const entry of bestLabelByGroup.values()) {
    labelFeatures.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: entry.point,
      },
      properties: {
        code: entry.code,
        groupCode: entry.groupCode,
        name: entry.name,
        label: entry.label,
        tier: entry.tier,
        isDistrict: options.isDistrictMode && !entry.isSpecialArea,
        isSpecialArea: entry.isSpecialArea,
      },
    });
  }

  return {
    fills: {
      type: "FeatureCollection",
      features: fillFeatures,
    },
    outerBorders,
    internalBorders,
    labels: {
      type: "FeatureCollection",
      features: labelFeatures,
    },
    colorByGroupCode,
  };
}

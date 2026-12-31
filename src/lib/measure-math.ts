import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";
import { haversineDistanceKm } from "./geo-math";
import type { ElevationUnit } from "./ph-presets";

export type MeasureMode = "distance" | "area";

const EARTH_RADIUS_M = 6_371_008.8;
const DEG_TO_RAD = Math.PI / 180;
const METERS_PER_MILE = 1_609.344;
const FEET_PER_METER = 3.280839895;
const SQ_METERS_PER_SQ_MILE = 2_589_988.110336;
const SQ_METERS_PER_ACRE = 4_046.8564224;

export interface MeasureSummary {
  mode: MeasureMode;
  pointCount: number;
  totalDistanceMeters: number;
  segmentDistancesMeters: number[];
  areaSqMeters: number;
  perimeterMeters: number;
}

/**
 * Compute segment-by-segment and total geodesic distance along a polyline of [lng, lat] vertices.
 */
export function computePolylineDistanceMeters(points: readonly [number, number][]): {
  totalMeters: number;
  segmentMeters: number[];
} {
  if (points.length < 2) {
    return { totalMeters: 0, segmentMeters: [] };
  }
  const segmentMeters: number[] = [];
  let totalMeters = 0;
  for (let i = 1; i < points.length; i++) {
    const [lng1, lat1] = points[i - 1];
    const [lng2, lat2] = points[i];
    const meters = haversineDistanceKm(lng1, lat1, lng2, lat2) * 1000;
    segmentMeters.push(meters);
    totalMeters += meters;
  }
  return { totalMeters, segmentMeters };
}

/**
 * Compute spherical polygon ring area in square meters using Chamberlain-Duquette's
 * geodesic ring area formula on a WGS84 mean-radius sphere.
 */
export function computeRingAreaSqMeters(ring: readonly Position[]): number {
  const n = ring.length;
  if (n < 3) return 0;

  let total = 0;
  for (let i = 0; i < n; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % n];
    const p3 = ring[(i + 2) % n];
    const lon1 = p1[0] * DEG_TO_RAD;
    const lat2 = p2[1] * DEG_TO_RAD;
    const lon3 = p3[0] * DEG_TO_RAD;
    total += (lon3 - lon1) * Math.sin(lat2);
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

/**
 * Compute geodesic area (m²) of a simple polygon defined by [lng, lat] vertices.
 */
export function computePolygonAreaSqMeters(points: readonly [number, number][]): number {
  if (points.length < 3) return 0;
  return computeRingAreaSqMeters(points);
}

/**
 * Compute geodesic area in km² for any GeoJSON Polygon or MultiPolygon (handling inner holes).
 */
export function computeGeoJsonAreaSqKm(geometry: Geometry | null | undefined): number | null {
  if (!geometry) return null;

  const polygonArea = (rings: Position[][]): number => {
    if (!rings.length) return 0;
    let area = computeRingAreaSqMeters(rings[0]);
    for (let i = 1; i < rings.length; i++) {
      area -= computeRingAreaSqMeters(rings[i]);
    }
    return Math.max(0, area);
  };

  if (geometry.type === "Polygon") {
    return polygonArea((geometry as Polygon).coordinates) / 1_000_000;
  }
  if (geometry.type === "MultiPolygon") {
    let sum = 0;
    for (const poly of (geometry as MultiPolygon).coordinates) {
      sum += polygonArea(poly);
    }
    return sum / 1_000_000;
  }
  return null;
}

export function summarizeMeasurement(
  points: readonly [number, number][],
  mode: MeasureMode
): MeasureSummary {
  const { totalMeters, segmentMeters } = computePolylineDistanceMeters(points);
  let areaSqMeters = 0;
  let perimeterMeters = totalMeters;

  if (mode === "area" && points.length >= 3) {
    areaSqMeters = computePolygonAreaSqMeters(points);
    const [lastLng, lastLat] = points[points.length - 1];
    const [firstLng, firstLat] = points[0];
    perimeterMeters = totalMeters + haversineDistanceKm(lastLng, lastLat, firstLng, firstLat) * 1000;
  }

  return {
    mode,
    pointCount: points.length,
    totalDistanceMeters: totalMeters,
    segmentDistancesMeters: segmentMeters,
    areaSqMeters,
    perimeterMeters,
  };
}

export function formatDistance(meters: number, unit: ElevationUnit): string {
  if (!Number.isFinite(meters) || meters < 0) return unit === "ft" ? "0 ft" : "0 m";
  if (unit === "ft") {
    const miles = meters / METERS_PER_MILE;
    if (miles >= 0.25) {
      return `${miles >= 100 ? miles.toFixed(1) : miles.toFixed(2)} mi`;
    }
    return `${Math.round(meters * FEET_PER_METER).toLocaleString("en-US")} ft`;
  }
  if (meters >= 1000) {
    const km = meters / 1000;
    return `${km >= 100 ? km.toFixed(1) : km.toFixed(2)} km`;
  }
  return `${Math.round(meters).toLocaleString("en-US")} m`;
}

export function formatArea(sqMeters: number, unit: ElevationUnit): string {
  if (!Number.isFinite(sqMeters) || sqMeters <= 0) {
    return unit === "ft" ? "0 acres" : "0 ha";
  }
  if (sqMeters < (unit === "ft" ? SQ_METERS_PER_ACRE / 10 : 100)) {
    const area = unit === "ft" ? sqMeters * FEET_PER_METER ** 2 : sqMeters;
    const value = area < 0.1 ? "<0.1" : area.toLocaleString("en-US", { maximumFractionDigits: 1 });
    return `${value} ${unit}²`;
  }
  if (unit === "ft") {
    const sqMi = sqMeters / SQ_METERS_PER_SQ_MILE;
    if (sqMi >= 0.5) {
      return `${sqMi >= 100 ? sqMi.toFixed(1) : sqMi.toFixed(2)} sq mi`;
    }
    const acres = sqMeters / SQ_METERS_PER_ACRE;
    return `${acres >= 100 ? Math.round(acres).toLocaleString("en-US") : acres.toFixed(1)} acres`;
  }
  const sqKm = sqMeters / 1_000_000;
  if (sqKm >= 1) {
    return `${sqKm >= 100 ? sqKm.toFixed(1) : sqKm.toFixed(2)} km²`;
  }
  const hectares = sqMeters / 10_000;
  return `${hectares >= 10 ? hectares.toFixed(1) : hectares.toFixed(2)} ha`;
}

/**
 * Build a GeoJSON FeatureCollection for rendering measurement polygons, lines, and vertex markers.
 */
export function buildMeasurementGeoJson(
  points: readonly [number, number][],
  mode: MeasureMode
): FeatureCollection {
  const features: Feature[] = [];

  if (mode === "area" && points.length >= 3) {
    const closedRing = [...points, points[0]];
    features.push({
      type: "Feature",
      properties: { kind: "measure-fill" },
      geometry: {
        type: "Polygon",
        coordinates: [closedRing],
      },
    });
    features.push({
      type: "Feature",
      properties: { kind: "measure-line" },
      geometry: {
        type: "LineString",
        coordinates: closedRing,
      },
    });
  } else if (points.length >= 2) {
    features.push({
      type: "Feature",
      properties: { kind: "measure-line" },
      geometry: {
        type: "LineString",
        coordinates: [...points],
      },
    });
  }

  for (let i = 0; i < points.length; i++) {
    features.push({
      type: "Feature",
      properties: {
        kind: "measure-vertex",
        index: i + 1,
      },
      geometry: {
        type: "Point",
        coordinates: points[i],
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

import type { FeatureCollection, Point, Polygon, Position } from "geojson";
import { METERS_TO_FEET, PH_MAX_BOUNDS, type ElevationUnit } from "./ph-presets";

export type LocationTrackerMode = "off" | "acquiring" | "following" | "locating" | "error";

export interface TrackedLocationFix {
  lng: number;
  lat: number;
  accuracyMeters: number;
  heading: number | null;
  speedMps: number | null;
  timestamp: number;
}

export type UserLocationPointCollection = FeatureCollection<
  Point,
  { accuracyMeters: number; heading: number | null }
>;

export type UserAccuracyCircleCollection = FeatureCollection<
  Polygon,
  { accuracyMeters: number }
>;

export const EMPTY_USER_LOCATION_POINT: UserLocationPointCollection = {
  type: "FeatureCollection",
  features: [],
};

export const EMPTY_USER_ACCURACY_CIRCLE: UserAccuracyCircleCollection = {
  type: "FeatureCollection",
  features: [],
};

const EARTH_RADIUS_METERS = 6_371_000;

export function isWithinPhilippinesBounds(lng: number, lat: number): boolean {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  return (
    lng >= PH_MAX_BOUNDS[0][0] &&
    lng <= PH_MAX_BOUNDS[1][0] &&
    lat >= PH_MAX_BOUNDS[0][1] &&
    lat <= PH_MAX_BOUNDS[1][1]
  );
}

/**
 * Build a geodesic circle polygon around [lng, lat] representing GPS accuracy radius.
 */
export function buildAccuracyCircleGeoJSON(
  lng: number,
  lat: number,
  accuracyMeters: number,
  steps = 48
): UserAccuracyCircleCollection {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || !Number.isFinite(accuracyMeters)) {
    return EMPTY_USER_ACCURACY_CIRCLE;
  }

  const clampedRadius = Math.max(4, Math.min(15_000, accuracyMeters));
  const latRad = (lat * Math.PI) / 180;
  const dLat = (clampedRadius / EARTH_RADIUS_METERS) * (180 / Math.PI);
  const cosLat = Math.max(0.05, Math.cos(latRad));
  const dLng = dLat / cosLat;

  const ring: Position[] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([lng + Math.cos(theta) * dLng, lat + Math.sin(theta) * dLat]);
  }

  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [ring],
        },
        properties: {
          accuracyMeters: Math.round(clampedRadius),
        },
      },
    ],
  };
}

export function buildUserLocationGeoJSON(
  lng: number,
  lat: number,
  accuracyMeters: number,
  heading: number | null
): UserLocationPointCollection {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    return EMPTY_USER_LOCATION_POINT;
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [lng, lat],
        },
        properties: {
          accuracyMeters: Math.round(Math.max(1, accuracyMeters)),
          heading,
        },
      },
    ],
  };
}

export function formatAccuracy(meters: number, unit: ElevationUnit): string {
  if (!Number.isFinite(meters) || meters <= 0) return "";
  if (unit === "ft") {
    const feet = Math.round(meters * METERS_TO_FEET);
    return `±${feet.toLocaleString("en-US")}ft`;
  }
  if (meters >= 1000) {
    return `±${(meters / 1000).toFixed(1)}km`;
  }
  return `±${Math.round(meters).toLocaleString("en-US")}m`;
}

export function formatGeolocationError(code: number): string {
  if (code === 1) {
    return "Location permission denied. Allow GPS access in your browser settings.";
  }
  if (code === 2) {
    return "GPS position unavailable right now. Check device location services.";
  }
  if (code === 3) {
    return "Location request timed out. Move to an open area and try again.";
  }
  return "Could not access your current location.";
}

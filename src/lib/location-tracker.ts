import type { FeatureCollection, Point, Polygon, Position } from "geojson";
import { METERS_TO_FEET, PH_MAX_BOUNDS, type ElevationUnit } from "./ph-presets";

export type LocationTrackerMode = "off" | "acquiring" | "following" | "locating" | "error";
export type LocationQualityTier = "manual" | "precise" | "moderate" | "approximate";

export interface TrackedLocationFix {
  lng: number;
  lat: number;
  accuracyMeters: number;
  heading: number | null;
  speedMps: number | null;
  timestamp: number;
  source?: "gps" | "manual";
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
export const CALIBRATED_LOCATION_STORAGE_KEY = "mga-lupain:calibrated-location:v1";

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
 * Classifies how reliable a browser geolocation reading is so desktop/PC users
 * on coarse IP geolocation get honest feedback and an option to calibrate.
 */
export function getLocationQuality(
  accuracyMeters: number,
  source: "gps" | "manual" = "gps"
): { tier: LocationQualityTier; label: string; isCoarse: boolean } {
  if (source === "manual") {
    return { tier: "manual", label: "Calibrated pin", isCoarse: false };
  }
  if (accuracyMeters <= 30) {
    return { tier: "precise", label: "Precise GPS", isCoarse: false };
  }
  if (accuracyMeters <= 300) {
    return { tier: "moderate", label: "Wi-Fi location", isCoarse: false };
  }
  return { tier: "approximate", label: "Approximate (PC / IP)", isCoarse: true };
}

/**
 * Chooses a camera zoom level proportional to accuracy radius so coarse desktop
 * IP fixes (±5–50 km) frame the uncertainty area instead of blindly zooming
 * to street level kilometers away from the user.
 */
export function getZoomForLocationAccuracy(
  accuracyMeters: number,
  source: "gps" | "manual" = "gps"
): number {
  if (source === "manual" || accuracyMeters <= 25) return 15.8;
  if (accuracyMeters <= 100) return 15.0;
  if (accuracyMeters <= 350) return 14.0;
  if (accuracyMeters <= 1_500) return 12.8;
  if (accuracyMeters <= 6_000) return 11.4;
  return 10.2;
}

/**
 * Rejects degraded coarse spikes (common on desktop Wi-Fi/IP or cell fallback)
 * and applies inverse-variance smoothing when consecutive readings are close in
 * time and accuracy so jitter settles tightly onto the true spot.
 */
export function filterAndSmoothLocationFix(
  prev: TrackedLocationFix | null,
  incoming: TrackedLocationFix
): TrackedLocationFix {
  if (!prev || incoming.source === "manual") {
    return incoming;
  }

  // Never let a coarse background sensor reading overwrite a user-calibrated pin
  if (prev.source === "manual") {
    return prev;
  }

  const ageMs = Math.max(0, incoming.timestamp - prev.timestamp);

  // If we already have a reasonably fresh fix (< 45s) and the new fix is > 2x worse, reject the regression
  if (ageMs < 45_000 && incoming.accuracyMeters > Math.max(80, prev.accuracyMeters * 2)) {
    return prev;
  }

  // If the incoming fix is dramatically sharper (< 40% of previous uncertainty), snap straight to it
  if (incoming.accuracyMeters < prev.accuracyMeters * 0.4) {
    return incoming;
  }

  // If the user is actively moving fast (> 2 m/s), prefer responsiveness over smoothing
  if (incoming.speedMps !== null && incoming.speedMps > 2.0) {
    return incoming;
  }

  // Accuracy-weighted blend for recent fixes (inverse-variance weighting)
  if (ageMs < 20_000) {
    const prevVar = Math.max(25, prev.accuracyMeters * prev.accuracyMeters);
    const incVar = Math.max(25, incoming.accuracyMeters * incoming.accuracyMeters);
    // Favor newer reading slightly (1.25x) so real slow movement still tracks smoothly
    const wPrev = 1 / prevVar;
    const wInc = 1.25 / incVar;
    const wSum = wPrev + wInc;

    return {
      lng: (prev.lng * wPrev + incoming.lng * wInc) / wSum,
      lat: (prev.lat * wPrev + incoming.lat * wInc) / wSum,
      accuracyMeters: Math.min(incoming.accuracyMeters, (prev.accuracyMeters + incoming.accuracyMeters) / 2),
      heading: incoming.heading ?? prev.heading,
      speedMps: incoming.speedMps,
      timestamp: incoming.timestamp,
      source: "gps",
    };
  }

  return incoming;
}

export function loadSavedCalibratedPin(): TrackedLocationFix | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CALIBRATED_LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lng?: unknown; lat?: unknown; timestamp?: unknown };
    if (
      typeof parsed.lng === "number" &&
      typeof parsed.lat === "number" &&
      isWithinPhilippinesBounds(parsed.lng, parsed.lat)
    ) {
      return {
        lng: parsed.lng,
        lat: parsed.lat,
        accuracyMeters: 8,
        heading: null,
        speedMps: null,
        timestamp: typeof parsed.timestamp === "number" ? parsed.timestamp : Date.now(),
        source: "manual",
      };
    }
  } catch {
    // Ignore storage read errors in private browsing modes
  }
  return null;
}

export function saveCalibratedPin(lng: number, lat: number): void {
  if (typeof window === "undefined" || !isWithinPhilippinesBounds(lng, lat)) return;
  try {
    window.localStorage.setItem(
      CALIBRATED_LOCATION_STORAGE_KEY,
      JSON.stringify({ lng, lat, timestamp: Date.now() })
    );
  } catch {
    // Ignore storage quota/private mode errors
  }
}

export function clearSavedCalibratedPin(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CALIBRATED_LOCATION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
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
    return `±${feet.toLocaleString("en-US")} ft`;
  }
  if (meters >= 1000) {
    return `±${(meters / 1000).toFixed(1)} km`;
  }
  return `±${Math.round(meters).toLocaleString("en-US")} m`;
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

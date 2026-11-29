import { PH_MAX_BOUNDS, PH_MAX_ZOOM, PH_MIN_ZOOM } from "./ph-presets";
import type { PlaceTier } from "./place-boundaries";

export type UrlLocationState =
  | {
      kind: "coordinate";
      lat: number;
      lng: number;
      zoom?: number;
      pitch?: number;
      bearing?: number;
      label?: string;
    }
  | {
      kind: "place";
      name: string;
      tier: PlaceTier;
      lat: number;
      lng: number;
      zoom?: number;
      osmType?: "node" | "way" | "relation";
      osmId?: number;
    }
  | {
      kind: "preset";
      presetId: string;
      lat: number;
      lng: number;
      zoom?: number;
      pitch?: number;
      bearing?: number;
    };

const VALID_TIERS: ReadonlySet<PlaceTier> = new Set([
  "region",
  "province",
  "city",
  "municipality",
  "barangay",
  "island",
  "place",
]);

const MAX_URL_TEXT_LENGTH = 100;
const UNSAFE_URL_CHARS = /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/**
 * Strip control characters and Unicode bidi-override spoofing sequences from
 * untrusted URL query strings before rendering them in the UI or querying APIs.
 */
export function sanitizeUrlText(
  raw: string | null,
  maxLength = MAX_URL_TEXT_LENGTH
): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(UNSAFE_URL_CHARS, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
  return cleaned.length > 0 ? cleaned : undefined;
}

function isWithinPhBounds(lng: number, lat: number): boolean {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= PH_MAX_BOUNDS[0][0] &&
    lng <= PH_MAX_BOUNDS[1][0] &&
    lat >= PH_MAX_BOUNDS[0][1] &&
    lat <= PH_MAX_BOUNDS[1][1]
  );
}

function parseOptionalNumber(
  raw: string | null,
  min: number,
  max: number
): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, n));
}

function parseOsmParam(
  raw: string | null
): { osmType: "node" | "way" | "relation"; osmId: number } | undefined {
  if (!raw) return undefined;
  const match = /^(node|way|relation):(\d+)$/i.exec(raw.trim());
  if (!match) return undefined;
  const osmType = match[1].toLowerCase() as "node" | "way" | "relation";
  const osmId = Number.parseInt(match[2], 10);
  if (!Number.isFinite(osmId) || osmId <= 0) return undefined;
  return { osmType, osmId };
}

/**
 * Parse a shared map URL query string into a validated initial target.
 */
export function parseUrlLocationState(search: string): UrlLocationState | null {
  if (!search || search.length <= 1) return null;

  const params = new URLSearchParams(search);
  const latRaw = params.get("lat");
  const lngRaw = params.get("lng");
  const lat = latRaw !== null ? Number.parseFloat(latRaw) : Number.NaN;
  const lng = lngRaw !== null ? Number.parseFloat(lngRaw) : Number.NaN;

  const zoom = parseOptionalNumber(params.get("z"), PH_MIN_ZOOM, PH_MAX_ZOOM);
  const pitch = parseOptionalNumber(params.get("p"), 0, 78);
  const bearing = parseOptionalNumber(params.get("b"), -180, 180);

  const rawPresetId = sanitizeUrlText(params.get("preset"), 48);
  const presetId =
    rawPresetId && /^[a-z0-9-]+$/i.test(rawPresetId) ? rawPresetId.toLowerCase() : undefined;
  if (presetId) {
    return {
      kind: "preset",
      presetId,
      lat: isWithinPhBounds(lng, lat) ? lat : 12.8,
      lng: isWithinPhBounds(lng, lat) ? lng : 122.5,
      zoom,
      pitch,
      bearing,
    };
  }

  if (!isWithinPhBounds(lng, lat)) {
    return null;
  }

  const placeName = sanitizeUrlText(params.get("place"), MAX_URL_TEXT_LENGTH);
  if (placeName) {
    const rawTier = (params.get("tier")?.trim().toLowerCase() ?? "place") as PlaceTier;
    const tier: PlaceTier = VALID_TIERS.has(rawTier) ? rawTier : "place";
    const osm = parseOsmParam(params.get("osm"));
    return {
      kind: "place",
      name: placeName,
      tier,
      lat,
      lng,
      zoom,
      osmType: osm?.osmType,
      osmId: osm?.osmId,
    };
  }

  const label = sanitizeUrlText(params.get("label"), MAX_URL_TEXT_LENGTH);
  return {
    kind: "coordinate",
    lat,
    lng,
    zoom,
    pitch,
    bearing,
    label,
  };
}

/**
 * Update the browser URL in-place without triggering navigation or history spam.
 */
export function replaceUrlLocationState(state: UrlLocationState | null): void {
  if (typeof window === "undefined") return;

  const basePath = window.location.pathname || "/";
  if (!state) {
    if (window.location.search) {
      window.history.replaceState(null, "", basePath);
    }
    return;
  }

  const params = new URLSearchParams();

  if (state.kind === "preset") {
    params.set("preset", state.presetId);
    params.set("lat", state.lat.toFixed(5));
    params.set("lng", state.lng.toFixed(5));
    if (state.zoom !== undefined) params.set("z", state.zoom.toFixed(1));
    if (state.pitch !== undefined) params.set("p", String(Math.round(state.pitch)));
    if (state.bearing !== undefined) params.set("b", String(Math.round(state.bearing)));
  } else if (state.kind === "place") {
    params.set("place", state.name);
    params.set("tier", state.tier);
    params.set("lat", state.lat.toFixed(5));
    params.set("lng", state.lng.toFixed(5));
    if (state.zoom !== undefined) params.set("z", state.zoom.toFixed(1));
    if (state.osmType && state.osmId) {
      params.set("osm", `${state.osmType}:${state.osmId}`);
    }
  } else {
    params.set("lat", state.lat.toFixed(5));
    params.set("lng", state.lng.toFixed(5));
    if (state.zoom !== undefined) params.set("z", state.zoom.toFixed(1));
    if (state.pitch !== undefined) params.set("p", String(Math.round(state.pitch)));
    if (state.bearing !== undefined) params.set("b", String(Math.round(state.bearing)));
    if (state.label) params.set("label", state.label);
  }

  const nextUrl = `${basePath}?${params.toString()}`;
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState(null, "", nextUrl);
  }
}

/**
 * Copy the current shareable map URL to the clipboard with a safe fallback
 * when navigator.clipboard is unavailable.
 */
export async function copyCurrentUrlToClipboard(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const url = window.location.href;

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = url;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

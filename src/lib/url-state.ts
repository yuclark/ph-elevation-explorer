import {
  PH_MAX_BOUNDS,
  PH_MAX_ZOOM,
  PH_MIN_ZOOM,
  type AnalysisMode,
  type FloodSubMode,
} from "./ph-presets";
import type { PlaceTier } from "./place-boundaries";
import {
  clampFloodDepth,
  DEFAULT_FLOOD_DEPTH_M,
} from "./flood-overlay";

export interface UrlAnalysisState {
  mode: AnalysisMode;
  floodMode: FloodSubMode;
  floodDepth: number;
}

const VALID_ANALYSIS_MODES: ReadonlySet<AnalysisMode> = new Set([
  "off",
  "flood",
  "heat",
  "walk",
]);
const VALID_FLOOD_MODES: ReadonlySet<FloodSubMode> = new Set([
  "rise",
  "susceptibility",
]);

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
 * Parse and strictly clamp analytical overlay query parameters (`mode`, `floodMode`,
 * `floodDepth`), safely falling back to defaults for invalid or out-of-range values.
 */
export function parseUrlAnalysisState(search: string): UrlAnalysisState {
  const defaults: UrlAnalysisState = {
    mode: "off",
    floodMode: "rise",
    floodDepth: DEFAULT_FLOOD_DEPTH_M,
  };
  if (!search || search.length <= 1) return defaults;

  const params = new URLSearchParams(search);
  const rawMode = sanitizeUrlText(params.get("mode"), 16)?.toLowerCase() as
    | AnalysisMode
    | undefined;
  const mode: AnalysisMode =
    rawMode && VALID_ANALYSIS_MODES.has(rawMode) ? rawMode : "off";

  const rawFloodMode = sanitizeUrlText(params.get("floodMode"), 24)?.toLowerCase() as
    | FloodSubMode
    | undefined;
  const floodMode: FloodSubMode =
    rawFloodMode && VALID_FLOOD_MODES.has(rawFloodMode) ? rawFloodMode : "rise";

  const rawDepth = params.get("floodDepth");
  const parsedDepth =
    rawDepth !== null && rawDepth.trim() !== ""
      ? Number.parseFloat(rawDepth)
      : Number.NaN;
  const floodDepth = Number.isFinite(parsedDepth)
    ? clampFloodDepth(parsedDepth)
    : DEFAULT_FLOOD_DEPTH_M;

  return { mode, floodMode, floodDepth };
}

/**
 * Serialize location + analysis overlay state into a clean query string (without leading `?`).
 */
export function serializeUrlState(
  state: UrlLocationState | null,
  analysis?: UrlAnalysisState
): string {
  const params = new URLSearchParams();

  if (state) {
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
  }

  if (analysis && analysis.mode !== "off") {
    params.set("mode", analysis.mode);
    if (analysis.mode === "flood") {
      params.set("floodMode", analysis.floodMode);
      if (analysis.floodMode === "rise") {
        params.set("floodDepth", clampFloodDepth(analysis.floodDepth).toFixed(1));
      }
    }
  }

  return params.toString();
}

/**
 * Update the browser URL in-place without triggering navigation or history spam.
 * When `analysis` is omitted, any existing valid analysis params in the URL are preserved.
 */
export function replaceUrlLocationState(
  state: UrlLocationState | null,
  analysis?: UrlAnalysisState
): void {
  if (typeof window === "undefined") return;

  const basePath = window.location.pathname || "/";
  const resolvedAnalysis = analysis ?? parseUrlAnalysisState(window.location.search);
  const queryString = serializeUrlState(state, resolvedAnalysis);
  const nextUrl = queryString ? `${basePath}?${queryString}` : basePath;
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState(null, "", nextUrl);
  }
}

/**
 * Update only the analytical overlay query parameters while keeping the active
 * location/place query parameters intact.
 */
export function replaceUrlAnalysisState(analysis: UrlAnalysisState): void {
  if (typeof window === "undefined") return;
  const currentLocation = parseUrlLocationState(window.location.search);
  replaceUrlLocationState(currentLocation, analysis);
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

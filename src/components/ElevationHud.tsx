"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Eye, Link2, X } from "lucide-react";
import {
  formatElevation,
  getActiveContourInterval,
  type AnalysisMode,
  type ElevationUnit,
  type TemperatureUnit,
} from "@/lib/ph-presets";
import {
  formatCoastDistance,
  type CoastDistanceResult,
} from "@/lib/coast-distance";
import type { FloodExposureAssessment } from "@/lib/flood-overlay";
import {
  formatTemperature,
  type PagasaHeatCategory,
} from "@/lib/urban-heat";
import type { WalkabilityAssessment } from "@/lib/walkability";
import type { WeatherSnapshot } from "@/lib/weather-client";
import { copyCurrentUrlToClipboard } from "@/lib/url-state";

export interface CursorTelemetry {
  lng: number;
  lat: number;
  elevationMeters: number | null;
  coast?: CoastDistanceResult | null;
  source?: "cursor" | "tap" | "center" | "gps" | "locked";
  label?: string;
}

export interface HudHeatSummary {
  adjustedTempC: number;
  heatIndexC: number;
  category: PagasaHeatCategory;
  relativeHumidity: number;
  windSpeedKmh: number;
  uvIndex: number;
}

interface ElevationHudProps {
  cursor: CursorTelemetry | null;
  zoom: number;
  pitch: number;
  bearing: number;
  unit: ElevationUnit;
  tempUnit: TemperatureUnit;
  showTerrain: boolean;
  showCoastDistance: boolean;
  coastIndexReady: boolean;
  streetViewMode: boolean;
  onToggleStreetViewMode: () => void;
  isLocked?: boolean;
  onUnlock?: () => void;
  analysisMode?: AnalysisMode;
  weather?: WeatherSnapshot | null;
  weatherLoading?: boolean;
  floodExposure?: FloodExposureAssessment | null;
  heatSummary?: HudHeatSummary | null;
  walkability?: WalkabilityAssessment | null;
}

export function ElevationHud({
  cursor,
  zoom,
  pitch,
  bearing,
  unit,
  tempUnit,
  showTerrain,
  showCoastDistance,
  coastIndexReady,
  streetViewMode,
  onToggleStreetViewMode,
  isLocked = false,
  onUnlock,
  analysisMode = "off",
  weather = null,
  weatherLoading = false,
  floodExposure = null,
  heatSummary = null,
  walkability = null,
}: ElevationHudProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const handleCopyShareLink = async () => {
    const ok = await copyCurrentUrlToClipboard();
    if (!ok) return;
    setCopiedLink(true);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedLink(false);
      copiedTimerRef.current = null;
    }, 1800);
  };

  const contourInterval = getActiveContourInterval(zoom, unit);

  const clampedMeters =
    cursor?.elevationMeters !== null && cursor?.elevationMeters !== undefined
      ? Math.max(0, cursor.elevationMeters)
      : null;

  const formattedElevation = (() => {
    if (!showTerrain) return "2D";
    if (!cursor || clampedMeters === null) return "—";
    if (clampedMeters < 1) return unit === "ft" ? "0 ft" : "0 m";
    const raw = formatElevation(clampedMeters, unit);
    return raw.replace(/(m|ft)$/, " $1");
  })();

  const isSea = showTerrain && cursor !== null && clampedMeters !== null && clampedMeters < 1;

  const coastInfo = showCoastDistance ? cursor?.coast ?? null : null;
  const coastDisplay = (() => {
    if (!showCoastDistance) return null;
    if (!coastIndexReady) return { value: "…", caption: "to coast", isOffshore: false };
    if (!cursor || !coastInfo) {
      return { value: "—", caption: "to coast", isOffshore: false };
    }
    const formattedDist = formatCoastDistance(coastInfo.distanceMeters, unit).replace(
      /(km|mi|m|ft)$/,
      " $1"
    );
    if (!coastInfo.onLand) {
      return {
        value: formattedDist,
        caption: "offshore",
        isOffshore: true,
      };
    }
    return {
      value: formattedDist,
      caption: `${coastInfo.cardinal} coast`,
      isOffshore: false,
    };
  })();

  const elevationCaption =
    cursor?.source === "gps"
      ? "GPS elevation"
      : isSea
      ? "Sea level"
      : "Elevation";

  const formattedCoords = cursor
    ? `${Math.abs(cursor.lat).toFixed(3)}°${cursor.lat >= 0 ? "N" : "S"}, ${Math.abs(
        cursor.lng
      ).toFixed(3)}°${cursor.lng >= 0 ? "E" : "W"}`
    : "Hover terrain · Double-click to hold";

  const formattedCoordsFull = cursor
    ? `${Math.abs(cursor.lat).toFixed(4)}°${cursor.lat >= 0 ? "N" : "S"}, ${Math.abs(
        cursor.lng
      ).toFixed(4)}°${cursor.lng >= 0 ? "E" : "W"} · Zoom ${zoom.toFixed(1)} · Tilt ${Math.round(
        pitch
      )}° · Bearing ${Math.round(bearing)}°`
    : "Hover for live elevation · Double-click anywhere to hold";

  return (
    <div className="pointer-events-auto">
      <div className="atlas-panel rounded-[6px] px-3.5 py-2.5">
        {/* Primary metrics: Elevation & Nearest Coast / Sea */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
            <div className="flex shrink-0 items-baseline gap-1.5">
              {isLocked && (
                <span
                  className="h-1.5 w-1.5 shrink-0 self-center rounded-full bg-[#d4955a]"
                  aria-hidden="true"
                />
              )}
              <span className="text-[19px] leading-none font-semibold tracking-[-0.02em] tabular-nums text-[#f5f0e6]">
                {formattedElevation}
              </span>
              <span className="text-[11px] font-normal text-[#8e887d]">{elevationCaption}</span>
            </div>

            {coastDisplay && (
              <div
                className="flex shrink-0 items-baseline gap-1.5"
                title={
                  coastInfo
                    ? coastInfo.onLand
                      ? `Nearest shoreline is ${coastDisplay.value} ${coastInfo.cardinal}`
                      : `Over sea · ${coastDisplay.value} from nearest shoreline`
                    : "Distance to nearest shoreline"
                }
              >
                <span className="text-[15px] leading-none font-medium tracking-[-0.015em] tabular-nums text-[#dce8ee]">
                  {coastDisplay.value}
                </span>
                <span
                  className={`text-[11px] whitespace-nowrap ${
                    coastDisplay.isOffshore ? "text-[#82aec4]" : "text-[#b69878]"
                  }`}
                >
                  {coastDisplay.caption}
                </span>
              </div>
            )}
          </div>

          {isLocked && onUnlock && (
            <button
              type="button"
              onClick={onUnlock}
              aria-label="Release pinned elevation"
              title="Release held point (Esc)"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-[#8c877c] transition-colors hover:bg-[#ede7db]/10 hover:text-[#f3ede1]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Contextual Environmental Analysis Strip (matches Elevation + Coast typographic register) */}
        {analysisMode === "flood" && floodExposure && (
          <div className="mt-2 border-t border-[#ede7db]/8 pt-2 tabular-nums">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span
                  className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                  style={{ backgroundColor: floodExposure.overallColor }}
                  aria-hidden="true"
                />
                <span className="text-[14px] leading-none font-semibold tracking-[-0.015em] text-[#f5f0e6]">
                  {floodExposure.inundatedAtWaterLevel
                    ? `${floodExposure.inundationDepthMeters.toFixed(1)} m`
                    : floodExposure.overallTier}
                </span>
                <span className="text-[11px] text-[#8e887d]">
                  {floodExposure.inundatedAtWaterLevel ? "flood depth" : "flood risk"}
                </span>
              </div>
              {weather ? (
                <span className="text-[11px] text-[#9c968b]">
                  {weather.precipitationMmHr.toFixed(1)} mm/h ·{" "}
                  <span className="text-[#cfc8ba]">{weather.rainfallAdvisory.shortLabel}</span>
                </span>
              ) : (
                <span className="text-[11px] text-[#7c776d]">
                  {weatherLoading ? "Loading rain…" : "DEM estimate"}
                </span>
              )}
            </div>
            {weather && (
              <div className="mt-1 flex items-center justify-between text-[10.5px] text-[#7c776d]">
                <span>Past 24h {weather.rainfallPast24hMm.toFixed(0)} mm</span>
                <span>Next 24h {weather.rainfallNext24hMm.toFixed(0)} mm</span>
              </div>
            )}
          </div>
        )}

        {analysisMode === "heat" && heatSummary && (
          <div className="mt-2 border-t border-[#ede7db]/8 pt-2 tabular-nums">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span
                  className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                  style={{ backgroundColor: heatSummary.category.color }}
                  aria-hidden="true"
                />
                <span className="text-[14px] leading-none font-semibold tracking-[-0.015em] text-[#f5f0e6]">
                  {formatTemperature(heatSummary.heatIndexC, tempUnit, 0)}
                </span>
                <span className="text-[11px] text-[#8e887d]">heat index</span>
              </div>
              <span className="text-[11px] font-medium text-[#cfc8ba]">
                {heatSummary.category.label}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[10.5px] text-[#7c776d]">
              <span>
                Air {formatTemperature(heatSummary.adjustedTempC, tempUnit, 1)} · RH{" "}
                {Math.round(heatSummary.relativeHumidity)}%
              </span>
              <span>
                {Math.round(heatSummary.windSpeedKmh)} km/h · UV {heatSummary.uvIndex.toFixed(0)}
              </span>
            </div>
          </div>
        )}

        {analysisMode === "walk" && walkability && (
          <div className="mt-2 border-t border-[#ede7db]/8 pt-2 tabular-nums">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span
                  className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                  style={{ backgroundColor: walkability.ratingColor }}
                  aria-hidden="true"
                />
                <span className="text-[14px] leading-none font-semibold tracking-[-0.015em] text-[#f5f0e6]">
                  {walkability.overallScore}
                  <span className="text-[11px] font-normal text-[#7c776d]">/100</span>
                </span>
                <span className="text-[11px] text-[#8e887d]">
                  {walkability.ratingLabel.toLowerCase()}
                </span>
              </div>
              <span className="text-[11px] text-[#9c968b]">
                {walkability.slopePercent.toFixed(1)}% grade
                {walkability.heatIndexC !== null && (
                  <> · {formatTemperature(walkability.heatIndexC, tempUnit, 0)} HI</>
                )}
              </span>
            </div>
            <div className="mt-1 truncate text-[10.5px] text-[#7c776d]">
              {walkability.needsZoomForUrbanForm
                ? "Zoom to z13.5+ for street & shade score"
                : walkability.bestNote}
            </div>
          </div>
        )}

        {/* Quiet metadata + inline ghost actions */}
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#ede7db]/8 pt-1.5 text-[11px] tabular-nums text-[#8e887d]">
          <div className="flex min-w-0 items-center gap-1.5" title={formattedCoordsFull}>
            <span className="truncate">{formattedCoords}</span>
            {cursor && (
              <span className="hidden shrink-0 text-[#6e6960] sm:inline">
                · {contourInterval ? contourInterval : `Z${zoom.toFixed(1)}`}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              title="Copy shareable link"
              className={`flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors ${
                copiedLink
                  ? "bg-[#d4955a]/18 text-[#f3ede1]"
                  : "text-[#cfc8ba] hover:bg-[#ede7db]/10 hover:text-[#f5f0e6]"
              }`}
            >
              {copiedLink ? (
                <>
                  <Check className="h-3 w-3 shrink-0 text-[#d4955a]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3 w-3 shrink-0 text-[#9c968b]" />
                  <span>Share</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onToggleStreetViewMode}
              title={
                isLocked
                  ? "Open Street View at this held point"
                  : "Open 3D Street Level & 360° Google Street View"
              }
              className={`flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors ${
                streetViewMode
                  ? "bg-[#d4955a] text-[#111110]"
                  : "text-[#cfc8ba] hover:bg-[#ede7db]/10 hover:text-[#f5f0e6]"
              }`}
            >
              <Eye className="h-3 w-3 shrink-0" />
              <span>Street</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

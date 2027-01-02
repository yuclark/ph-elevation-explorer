"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Check, Eye, Link2, Mountain, Waves, X } from "lucide-react";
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
import { formatWeatherObservedTime } from "@/lib/geo-math";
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
  observedAt: string;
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
}

export const ElevationHud = memo(function ElevationHud({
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

  const isSea = showTerrain && clampedMeters !== null && clampedMeters < 1;
  const elevation = clampedMeters === null
    ? null
    : formatElevation(isSea ? 0 : clampedMeters, unit).replace(/(m|ft)$/, "");
  const coast = showCoastDistance && coastIndexReady ? cursor?.coast : null;
  const [distance, distanceUnit] = coast
    ? formatCoastDistance(coast.distanceMeters, unit).split(/(km|mi|m|ft)$/)
    : [];
  const elevationCaption = cursor?.source === "gps" ? "GPS elevation" : isSea ? "Sea level" : "Elevation";

  const formattedCoords = cursor
    ? `${Math.abs(cursor.lat).toFixed(3)}°${cursor.lat >= 0 ? "N" : "S"}, ${Math.abs(
        cursor.lng
      ).toFixed(3)}°${cursor.lng >= 0 ? "E" : "W"}`
    : undefined;

  const formattedCoordsFull = cursor
    ? `${Math.abs(cursor.lat).toFixed(4)}°${cursor.lat >= 0 ? "N" : "S"}, ${Math.abs(
        cursor.lng
      ).toFixed(4)}°${cursor.lng >= 0 ? "E" : "W"} · Zoom ${zoom.toFixed(1)} · Tilt ${Math.round(
        pitch
      )}° · Bearing ${Math.round(bearing)}°`
    : undefined;

  return (
    <section
      aria-label="Map readings"
      data-analysis={analysisMode}
      className="map-instrument atlas-readings pointer-events-auto @container w-full rounded-md px-4 text-xs tabular-nums"
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
        <div className="flex-1">
          <div className={`flex items-center gap-1.5 font-medium whitespace-nowrap ${!cursor && showTerrain ? "sr-only" : ""}`}>
            <Mountain size={15} className="text-(--ash)" />
            {showTerrain ? elevationCaption : "Map view"}
          </div>
          {showTerrain && elevation === null ? (
            <p className="mt-1 text-sm font-medium text-(--bone)">
              {cursor ? "Elevation unavailable" : (
                <>
                  <span className="sm:pointer-fine:hidden">Tap the map to check elevation</span>
                  <span className="hidden sm:pointer-fine:inline">Hover to read, double-click to pin</span>
                </>
              )}
            </p>
          ) : (
            <p className="mt-1 text-xl leading-7 font-semibold whitespace-nowrap @min-[280px]:text-[23px]">
              {showTerrain ? <>{elevation} <span className="text-sm font-medium text-(--ash)">{unit}</span></> : "2D"}
            </p>
          )}
        </div>
        {showCoastDistance && cursor && (
          <div className="flex-1 border-l border-(--ink-hairline) pl-3" title="Distance to nearest shoreline">
            <div className="flex items-center gap-1.5 font-medium whitespace-nowrap">
              <Waves size={15} className="text-(--ash)" />
              {coast ? (coast.onLand ? `${coast.cardinal} coast` : "Offshore") : "Nearest coast"}
            </div>
            <p className={distance
              ? "mt-1 text-xl leading-7 font-semibold whitespace-nowrap @min-[280px]:text-[23px]"
              : "mt-1 text-sm leading-7 text-(--ash)"}>
              {distance ? <>{distance} <span className="text-sm font-medium text-(--ash)">{distanceUnit}</span></> : (coastIndexReady ? "Unavailable" : "Loading…")}
            </p>
          </div>
        )}
      </div>

      {cursor && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-1 font-mono text-(--ash)" title={formattedCoordsFull}>
          <span>{formattedCoords}</span>
          {isLocked && onUnlock ? (
            <button
              type="button"
              onClick={onUnlock}
              aria-label="Release pinned elevation"
              title="Release held point (Esc)"
              className="-my-1 flex min-h-10 items-center gap-1 rounded-md px-1 font-sans font-medium text-(--ochre) hover:bg-white/10"
            >
              Pinned <X size={15} />
            </button>
          ) : isLocked ? (
            <span className="text-(--ash)">Pinned</span>
          ) : (
            <span>{contourInterval ?? `Z${zoom.toFixed(1)}`}</span>
          )}
        </div>
      )}

      {analysisMode === "flood" && floodExposure && (
        <div className="border-t border-(--ink-hairline) py-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex items-baseline gap-1.5">
              <span
                className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                style={{ backgroundColor: floodExposure.overallColor }}
                aria-hidden="true"
              />
              <span className="text-[14px] leading-none font-semibold tracking-[-0.015em] text-(--bone)">
                {floodExposure.inundatedAtWaterLevel
                  ? `${floodExposure.inundationDepthMeters.toFixed(1)} m`
                  : floodExposure.overallTier}
              </span>
              <span className="text-xs">
                {floodExposure.inundatedAtWaterLevel ? "flood depth" : "flood risk"}
              </span>
            </div>
            {weather ? (
              <span className="text-xs">
                {weather.precipitationMmHr.toFixed(1)} mm/h ·{" "}
                <span className="text-(--bone)">{weather.rainfallAdvisory.shortLabel}</span>
              </span>
            ) : (
              <span className="text-xs">
                {weatherLoading ? "Loading rain…" : "DEM estimate"}
              </span>
            )}
          </div>
          {weather && (
            <div className="mt-1 flex flex-wrap items-center justify-between text-xs">
              <span>Past 24h {weather.rainfallPast24hMm.toFixed(0)} mm</span>
              <span>Next 24h {weather.rainfallNext24hMm.toFixed(0)} mm</span>
            </div>
          )}
        </div>
      )}

      {analysisMode === "heat" && (
        <div className="border-t border-(--ink-hairline) py-2">
          {heatSummary ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div className="flex items-baseline gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                    style={{ backgroundColor: heatSummary.category.color }}
                    aria-hidden="true"
                  />
                  <span className="text-[14px] leading-none font-semibold tracking-[-0.015em] text-(--bone)">
                    {formatTemperature(heatSummary.heatIndexC, tempUnit, 0)}
                  </span>
                  <span className="text-xs">heat index</span>
                </div>
                <span className="text-xs font-medium text-(--bone)">
                  {heatSummary.category.label}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  Air {formatTemperature(heatSummary.adjustedTempC, tempUnit, 1)} · RH{" "}
                  {Math.round(heatSummary.relativeHumidity)}% ·{" "}
                  {Math.round(heatSummary.windSpeedKmh)} km/h
                </span>
                <span className="shrink-0">
                  {weatherLoading
                    ? "Updating…"
                    : formatWeatherObservedTime(heatSummary.observedAt)
                    ? `Live · ${formatWeatherObservedTime(heatSummary.observedAt)}`
                    : "Live"}
                </span>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span>
                {weatherLoading
                  ? "Loading weather…"
                  : "Live weather unavailable"}
              </span>
              <span className="text-xs">Open-Meteo</span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 border-t border-(--ink-hairline) py-1 text-[13px] font-medium text-(--bone)">
        <button
          type="button"
          onClick={() => void handleCopyShareLink()}
          title="Copy shareable link"
          className="flex min-h-10 items-center justify-center gap-2 rounded-md hover:bg-white/10 pointer-coarse:min-h-11"
        >
          {copiedLink ? <Check size={16} className="text-(--ash)" /> : <Link2 size={16} className="text-(--ash)" />}
          <span aria-live="polite">{copiedLink ? "Copied" : "Share"}</span>
        </button>
        <button
          type="button"
          onClick={onToggleStreetViewMode}
          aria-pressed={streetViewMode}
          title={isLocked ? "Open Street View at this held point" : "Open 3D Street Level & 360° Google Street View"}
          className="flex min-h-10 items-center justify-center gap-2 rounded-md hover:bg-white/10 aria-pressed:bg-(--ochre) aria-pressed:text-(--ink-surface) pointer-coarse:min-h-11"
        >
          <Eye size={16} />
          Street view
        </button>
      </div>
    </section>
  );
});

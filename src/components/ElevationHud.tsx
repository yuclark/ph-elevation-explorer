"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Eye, Link2, Lock, Unlock } from "lucide-react";
import {
  formatElevation,
  getActiveContourInterval,
  type ElevationUnit,
} from "@/lib/ph-presets";
import {
  formatCoastDistance,
  type CoastDistanceResult,
} from "@/lib/coast-distance";
import { copyCurrentUrlToClipboard } from "@/lib/url-state";

export interface CursorTelemetry {
  lng: number;
  lat: number;
  elevationMeters: number | null;
  coast?: CoastDistanceResult | null;
  source?: "cursor" | "tap" | "center" | "gps" | "locked";
  label?: string;
}

interface ElevationHudProps {
  cursor: CursorTelemetry | null;
  zoom: number;
  pitch: number;
  bearing: number;
  unit: ElevationUnit;
  showTerrain: boolean;
  showCoastDistance: boolean;
  coastIndexReady: boolean;
  streetViewMode: boolean;
  onToggleStreetViewMode: () => void;
  isLocked?: boolean;
  onUnlock?: () => void;
}

export function ElevationHud({
  cursor,
  zoom,
  pitch,
  bearing,
  unit,
  showTerrain,
  showCoastDistance,
  coastIndexReady,
  streetViewMode,
  onToggleStreetViewMode,
  isLocked = false,
  onUnlock,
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
    if (clampedMeters < 1) return unit === "ft" ? "0ft" : "0m";
    return formatElevation(clampedMeters, unit);
  })();

  const isSea = showTerrain && cursor !== null && clampedMeters !== null && clampedMeters < 1;

  const coastInfo = showCoastDistance ? cursor?.coast ?? null : null;
  const coastDisplay = (() => {
    if (!showCoastDistance) return null;
    if (!coastIndexReady) return { label: "COAST", value: "…", suffix: null, isOffshore: false };
    if (!cursor || !coastInfo) {
      return { label: "COAST", value: "—", suffix: null, isOffshore: false };
    }
    if (!coastInfo.onLand) {
      return {
        label: "SEA",
        value: formatCoastDistance(coastInfo.distanceMeters, unit),
        suffix: "OFFSHORE",
        isOffshore: true,
      };
    }
    return {
      label: "COAST",
      value: formatCoastDistance(coastInfo.distanceMeters, unit),
      suffix: coastInfo.cardinal,
      isOffshore: false,
    };
  })();

  const sourceTag =
    isLocked || cursor?.source === "locked"
      ? "LOCK"
      : cursor?.source === "gps"
      ? "GPS"
      : cursor?.source === "tap"
      ? "TAP"
      : cursor?.source === "center"
      ? "CTR"
      : "ELEV";

  const formattedCoords = cursor
    ? `${Math.abs(cursor.lat).toFixed(3)}°${cursor.lat >= 0 ? "N" : "S"} ${Math.abs(
        cursor.lng
      ).toFixed(3)}°${cursor.lng >= 0 ? "E" : "W"}`
    : "Tap or double-click to lock";

  const formattedCoordsFull = cursor
    ? `${Math.abs(cursor.lat).toFixed(4)}°${cursor.lat >= 0 ? "N" : "S"}  ${Math.abs(
        cursor.lng
      ).toFixed(4)}°${cursor.lng >= 0 ? "E" : "W"}`
    : "Hover for elevation · Double-click to lock";

  return (
    <div className="pointer-events-auto">
      <div
        className={`atlas-panel rounded-[3px] px-2.5 py-2 transition-colors sm:px-3.5 sm:py-2.5 ${
          isLocked ? "border-[#d4955a]/75" : ""
        }`}
      >
        {isLocked && (
          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[#d4955a]/25 pb-1.5 font-mono text-[9.5px] uppercase">
            <span className="flex min-w-0 items-center gap-1.5 text-[#d4955a]">
              <Lock className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate tracking-[0.08em]">
                {cursor?.label ? `Locked · ${cursor.label}` : "Locked · Elev & Sea Level"}
              </span>
            </span>
            {onUnlock && (
              <button
                type="button"
                onClick={onUnlock}
                title="Unlock elevation and sea-level readout (Esc)"
                className="flex shrink-0 items-center gap-1 rounded-[2px] border border-[#d4955a]/50 bg-[#d4955a]/15 px-1.5 py-0.5 text-[9px] tracking-[0.05em] text-[#f3ede1] transition-colors hover:bg-[#d4955a]/25"
              >
                <Unlock className="h-2.5 w-2.5" />
                <span>Unlock</span>
              </button>
            )}
          </div>
        )}
        {/* Elevation + Coast Distance + Zoom row */}
        <div className="flex items-baseline justify-between gap-2 sm:gap-3">
          <div className="flex min-w-0 items-baseline gap-2 sm:gap-2.5">
            <div className="flex shrink-0 items-baseline gap-1.5">
              <span className="font-mono text-[9.5px] tracking-[0.1em] text-[#8c877c] uppercase sm:text-[10px]">
                {sourceTag}
              </span>
              <span className="font-mono text-[18px] leading-none font-medium tabular-nums text-[#f3ede1] sm:text-[20px]">
                {formattedElevation}
              </span>
              {isSea && !showCoastDistance && (
                <span className="font-mono text-[9.5px] text-[#7c776d] sm:text-[10px]">
                  SEA
                </span>
              )}
            </div>

            {coastDisplay && (
              <>
                <span
                  className="h-3.5 w-px shrink-0 self-center bg-[#ede7db]/15"
                  aria-hidden="true"
                />
                <div
                  className="flex shrink-0 items-baseline gap-1"
                  title={
                    coastInfo
                      ? coastInfo.onLand
                        ? `Nearest sea/coast is ${coastDisplay.value} ${coastInfo.cardinal}`
                        : `Over sea · ${coastDisplay.value} from nearest shoreline`
                      : "Distance to nearest sea / coast"
                  }
                >
                  <span className="font-mono text-[9.5px] tracking-[0.1em] text-[#8c877c] uppercase sm:text-[10px]">
                    {coastDisplay.label}
                  </span>
                  <span className="font-mono text-[15px] leading-none font-medium tabular-nums text-[#e4eef3] sm:text-[16px]">
                    {coastDisplay.value}
                  </span>
                  {coastDisplay.suffix && (
                    <span
                      className={`font-mono text-[9px] tracking-[0.04em] sm:text-[9.5px] ${
                        coastDisplay.isOffshore ? "text-[#7fa7bb]" : "text-[#d4955a]"
                      }`}
                    >
                      {coastDisplay.suffix}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-baseline gap-1.5 font-mono text-[10px] whitespace-nowrap tabular-nums text-[#9c968b] sm:gap-2 sm:text-[10.5px]">
            <span>
              <span className="text-[#706b62]">Z</span>
              {zoom.toFixed(1)}
            </span>
            <span>{Math.round(pitch)}°</span>
            <span className="hidden sm:inline">{Math.round(bearing)}°</span>
          </div>
        </div>

        {/* Hairline telemetry strip + Street View trigger */}
        <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[#ede7db]/10 pt-1.5 font-mono text-[10px] tabular-nums text-[#938d82] sm:mt-2">
          <span className="min-w-0 truncate" title={formattedCoordsFull}>
            {formattedCoords}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {contourInterval && (
              <span className="hidden text-[9.5px] whitespace-nowrap text-[#d4955a] sm:inline">
                {contourInterval}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              title="Copy shareable link to current clicked location"
              className={`flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.04em] uppercase transition-colors ${
                copiedLink
                  ? "border-[#d4955a] bg-[#d4955a]/20 text-[#f3ede1]"
                  : "border-[#ede7db]/20 bg-[#ede7db]/[0.05] text-[#ede7db] hover:border-[#d4955a]/70 hover:text-[#d4955a]"
              }`}
            >
              {copiedLink ? (
                <>
                  <Check className="h-2.5 w-2.5 shrink-0 text-[#d4955a]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-2.5 w-2.5 shrink-0" />
                  <span>Share</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onToggleStreetViewMode}
              title="Drop a pin anywhere for 3D Street Level & 360° Google Street View"
              className={`flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.04em] uppercase transition-colors ${
                streetViewMode
                  ? "border-[#d4955a] bg-[#d4955a] text-[#111110]"
                  : "border-[#ede7db]/20 bg-[#ede7db]/[0.05] text-[#ede7db] hover:border-[#d4955a]/70 hover:text-[#d4955a]"
              }`}
            >
              <Eye className="h-2.5 w-2.5 shrink-0" />
              <span>Street</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

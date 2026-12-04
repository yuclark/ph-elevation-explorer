"use client";

import { Crosshair, Loader2, LocateFixed, MapPin, Navigation, RefreshCw, X } from "lucide-react";
import {
  formatAccuracy,
  getLocationQuality,
  type LocationTrackerMode,
  type TrackedLocationFix,
} from "@/lib/location-tracker";
import type { ElevationUnit } from "@/lib/ph-presets";
import type { ResolvedPlaceBoundary } from "@/lib/place-boundaries";

interface LocationTrackerCardProps {
  mode: LocationTrackerMode;
  fix: TrackedLocationFix | null;
  unit: ElevationUnit;
  currentBarangay: ResolvedPlaceBoundary | null;
  errorMessage: string | null;
  calibrating: boolean;
  onToggleCalibrate: () => void;
  onRefreshGps: () => void;
  onRecenter: () => void;
  onHighlightBarangay: (boundary: ResolvedPlaceBoundary) => void;
  onStop: () => void;
}

export function LocationTrackerCard({
  mode,
  fix,
  unit,
  currentBarangay,
  errorMessage,
  calibrating,
  onToggleCalibrate,
  onRefreshGps,
  onRecenter,
  onHighlightBarangay,
  onStop,
}: LocationTrackerCardProps) {
  if (mode === "off") return null;

  const quality = fix ? getLocationQuality(fix.accuracyMeters, fix.source) : null;
  const speedKmh =
    fix?.speedMps !== null && fix?.speedMps !== undefined && fix.speedMps > 0.5
      ? Math.round(fix.speedMps * 3.6)
      : null;

  return (
    <div className="pointer-events-auto w-full max-w-[320px]">
      <div className="atlas-panel rounded-[6px] px-3.5 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium">
              {calibrating ? (
                <>
                  <LocateFixed className="h-3.5 w-3.5 shrink-0 text-[#d4955a]" />
                  <span className="text-[#d4955a]">Click your exact spot on the map</span>
                </>
              ) : mode === "acquiring" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#d4955a]" />
                  <span className="text-[#d4955a]">Finding your location…</span>
                </>
              ) : mode === "error" ? (
                <>
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#e08a7a]" />
                  <span className="text-[#e08a7a]">Location unavailable</span>
                </>
              ) : (
                <>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      quality?.tier === "approximate"
                        ? "bg-[#d4955a]"
                        : "bg-[#3ba7d9]"
                    } ${mode === "following" && fix?.source !== "manual" ? "animate-pulse" : ""}`}
                  />
                  <span
                    className={
                      quality?.tier === "approximate" ? "text-[#e5be91]" : "text-[#7fd0f5]"
                    }
                  >
                    {quality?.label ?? (mode === "following" ? "Live location" : "Location")}
                  </span>
                </>
              )}
            </div>

            {mode === "error" && errorMessage ? (
              <p className="mt-1 text-[11.5px] leading-snug text-[#e08a7a]">{errorMessage}</p>
            ) : fix ? (
              <>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px] tabular-nums text-[#ede7db]">
                  <span>
                    {Math.abs(fix.lat).toFixed(5)}°{fix.lat >= 0 ? "N" : "S"},{" "}
                    {Math.abs(fix.lng).toFixed(5)}°{fix.lng >= 0 ? "E" : "W"}
                  </span>
                  {fix.source !== "manual" && (
                    <span className="text-[#8c877c]">
                      {formatAccuracy(fix.accuracyMeters, unit)}
                    </span>
                  )}
                  {speedKmh !== null && (
                    <span className="text-[#d4955a]">{speedKmh} km/h</span>
                  )}
                </div>

                {quality?.isCoarse && !calibrating && (
                  <p className="mt-1 text-[11px] leading-snug text-[#9c968b]">
                    PC IP location is approximate — set your exact spot to calibrate.
                  </p>
                )}

                {currentBarangay && (
                  <button
                    type="button"
                    onClick={() => onHighlightBarangay(currentBarangay)}
                    title={`Highlight ${currentBarangay.name} boundary`}
                    className="mt-1.5 flex w-full items-center gap-1.5 rounded-[4px] border border-[#ede7db]/12 bg-[#ede7db]/[0.04] px-2 py-1 text-left text-[11.5px] text-[#ede7db] transition-colors hover:border-[#f26b55]/60 hover:bg-[#f26b55]/10"
                  >
                    <MapPin className="h-3 w-3 shrink-0 text-[#f26b55]" />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{currentBarangay.name}</span>
                      <span className="text-[#938d82]"> · {currentBarangay.subtitle}</span>
                    </span>
                  </button>
                )}
              </>
            ) : (
              <p className="mt-1 text-[11px] text-[#938d82]">
                Waiting for GPS signal from your device…
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onStop}
            aria-label="Stop location tracking"
            title="Stop location tracking"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] text-[#8c877c] transition-colors hover:bg-[#ede7db]/10 hover:text-[#ede7db]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {(mode === "locating" || mode === "following" || mode === "error") && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleCalibrate}
              className={`flex min-h-[30px] flex-1 items-center justify-center gap-1.5 rounded-[4px] border px-2 py-1 text-[11.5px] font-medium transition-colors ${
                calibrating
                  ? "border-[#d4955a] bg-[#d4955a] text-[#111110]"
                  : "border-[#ede7db]/16 bg-[#ede7db]/[0.06] text-[#ede7db] hover:border-[#d4955a]/70 hover:text-[#f5f0e6]"
              }`}
            >
              <LocateFixed className="h-3 w-3 shrink-0" />
              <span>{calibrating ? "Cancel" : fix?.source === "manual" ? "Move pin" : "Set exact spot"}</span>
            </button>

            {fix?.source === "manual" || mode === "error" ? (
              <button
                type="button"
                onClick={onRefreshGps}
                title="Switch back to live device GPS / Wi-Fi location"
                className="flex min-h-[30px] items-center justify-center gap-1 rounded-[4px] border border-[#ede7db]/14 px-2.5 py-1 text-[11.5px] font-medium text-[#cfc8ba] transition-colors hover:border-[#3ba7d9]/60 hover:text-[#bce7fa]"
              >
                <RefreshCw className="h-3 w-3 shrink-0" />
                <span>GPS</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onRecenter}
                title="Re-center on location"
                className={`flex min-h-[30px] items-center justify-center gap-1 rounded-[4px] border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                  mode === "following"
                    ? "border-[#3ba7d9]/50 bg-[#3ba7d9]/18 text-[#bce7fa]"
                    : "border-[#ede7db]/14 text-[#cfc8ba] hover:border-[#3ba7d9]/60 hover:text-[#bce7fa]"
                }`}
              >
                {mode === "following" ? (
                  <Navigation className="h-3 w-3 shrink-0" />
                ) : (
                  <Crosshair className="h-3 w-3 shrink-0" />
                )}
                <span>{mode === "following" ? "Centered" : "Center"}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

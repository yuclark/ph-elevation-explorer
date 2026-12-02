"use client";

import { Crosshair, Loader2, MapPin, Navigation, X } from "lucide-react";
import {
  formatAccuracy,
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
  onRecenter,
  onHighlightBarangay,
  onStop,
}: LocationTrackerCardProps) {
  if (mode === "off") return null;

  const speedKmh =
    fix?.speedMps !== null && fix?.speedMps !== undefined && fix.speedMps > 0.5
      ? Math.round(fix.speedMps * 3.6)
      : null;

  return (
    <div className="pointer-events-auto w-full max-w-[320px]">
      <div className="atlas-panel rounded-[3px] px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.08em] uppercase">
              {mode === "acquiring" ? (
                <>
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#d4955a]" />
                  <span className="text-[#d4955a]">Acquiring GPS…</span>
                </>
              ) : mode === "error" ? (
                <>
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#e08a7a]" />
                  <span className="text-[#e08a7a]">Location Error</span>
                </>
              ) : (
                <>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full bg-[#3ba7d9] ${
                      mode === "following" ? "animate-pulse" : ""
                    }`}
                  />
                  <span className="text-[#7fd0f5]">
                    {mode === "following" ? "Live Tracking · Following" : "Live Tracking"}
                  </span>
                </>
              )}
            </div>

            {mode === "error" && errorMessage ? (
              <p className="mt-1 text-[11.5px] leading-snug text-[#e08a7a]">{errorMessage}</p>
            ) : fix ? (
              <>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono text-[10.5px] tabular-nums text-[#ede7db]">
                  <span>
                    {Math.abs(fix.lat).toFixed(5)}°{fix.lat >= 0 ? "N" : "S"}{" "}
                    {Math.abs(fix.lng).toFixed(5)}°{fix.lng >= 0 ? "E" : "W"}
                  </span>
                  <span className="text-[#8c877c]">
                    {formatAccuracy(fix.accuracyMeters, unit)}
                  </span>
                  {speedKmh !== null && (
                    <span className="text-[#d4955a]">{speedKmh} km/h</span>
                  )}
                </div>

                {currentBarangay && (
                  <button
                    type="button"
                    onClick={() => onHighlightBarangay(currentBarangay)}
                    title={`Highlight ${currentBarangay.name} boundary`}
                    className="mt-1.5 flex w-full items-center gap-1.5 rounded-[2px] border border-[#ede7db]/12 bg-[#ede7db]/[0.04] px-2 py-1 text-left text-[11.5px] text-[#ede7db] transition-colors hover:border-[#f26b55]/60 hover:bg-[#f26b55]/10"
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
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-[#8c877c] transition-colors hover:bg-[#ede7db]/10 hover:text-[#ede7db]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {(mode === "locating" || mode === "following" || mode === "error") && (
          <div className="mt-2 flex items-center gap-1.5">
            {mode !== "error" ? (
              <button
                type="button"
                onClick={onRecenter}
                className={`flex min-h-[30px] flex-1 items-center justify-center gap-1.5 rounded-[2px] border px-2 py-1 font-mono text-[10px] uppercase transition-colors ${
                  mode === "following"
                    ? "border-[#3ba7d9]/50 bg-[#3ba7d9]/18 text-[#bce7fa]"
                    : "border-[#ede7db]/18 bg-[#ede7db]/[0.06] text-[#ede7db] hover:border-[#3ba7d9]/60 hover:text-[#bce7fa]"
                }`}
              >
                {mode === "following" ? (
                  <>
                    <Navigation className="h-3 w-3 shrink-0" />
                    <span>Centered</span>
                  </>
                ) : (
                  <>
                    <Crosshair className="h-3 w-3 shrink-0" />
                    <span>Re-center &amp; Follow</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={onRecenter}
                className="flex min-h-[30px] flex-1 items-center justify-center gap-1.5 rounded-[2px] border border-[#ede7db]/18 bg-[#ede7db]/[0.06] px-2 py-1 font-mono text-[10px] text-[#ede7db] uppercase transition-colors hover:bg-[#ede7db]/12"
              >
                <Crosshair className="h-3 w-3 shrink-0 text-[#d4955a]" />
                <span>Retry GPS</span>
              </button>
            )}
            <button
              type="button"
              onClick={onStop}
              className="flex min-h-[30px] items-center justify-center rounded-[2px] border border-[#ede7db]/14 px-2.5 py-1 font-mono text-[10px] text-[#9c968b] uppercase transition-colors hover:border-[#ede7db]/30 hover:text-[#ede7db]"
            >
              Stop
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

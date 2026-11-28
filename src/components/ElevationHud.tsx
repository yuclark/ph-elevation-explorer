"use client";

import { Compass, Crosshair, Mountain } from "lucide-react";
import {
  formatElevation,
  getActiveContourInterval,
  type ElevationUnit,
} from "@/lib/ph-presets";

export interface CursorTelemetry {
  lng: number;
  lat: number;
  elevationMeters: number | null;
}

interface ElevationHudProps {
  cursor: CursorTelemetry | null;
  zoom: number;
  pitch: number;
  bearing: number;
  unit: ElevationUnit;
  showTerrain: boolean;
}

const MT_APO_METERS = 2954;

export function ElevationHud({
  cursor,
  zoom,
  pitch,
  bearing,
  unit,
  showTerrain,
}: ElevationHudProps) {
  const contourInterval = getActiveContourInterval(zoom, unit);

  const clampedMeters =
    cursor?.elevationMeters !== null && cursor?.elevationMeters !== undefined
      ? Math.max(0, cursor.elevationMeters)
      : null;

  const elevationPercent =
    clampedMeters !== null ? Math.min(100, (clampedMeters / MT_APO_METERS) * 100) : 0;

  const formattedElevation = (() => {
    if (!showTerrain) return "Terrain Off";
    if (!cursor || clampedMeters === null) return "—";
    if (clampedMeters < 1) return unit === "ft" ? "0ft (Sea)" : "0m (Sea)";
    return formatElevation(clampedMeters, unit);
  })();

  const formattedCoords = cursor
    ? `${Math.abs(cursor.lat).toFixed(4)}° ${cursor.lat >= 0 ? "N" : "S"}, ${Math.abs(
        cursor.lng
      ).toFixed(4)}° ${cursor.lng >= 0 ? "E" : "W"}`
    : "Move cursor over terrain";

  return (
    <div className="pointer-events-auto w-72 max-w-[calc(100vw-2rem)]">
      <div className="glass-panel rounded-2xl px-4 py-3 shadow-2xl">
        {/* Top readout: Live Elevation */}
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
              <Mountain className="h-3 w-3 text-sky-400" />
              Cursor Elevation
            </div>
            <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-white">
              {formattedElevation}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[10px] font-medium tracking-wider text-slate-400 uppercase">
              Zoom
            </div>
            <div className="font-mono text-sm font-semibold text-sky-300">
              Z{zoom.toFixed(1)}
            </div>
          </div>
        </div>

        {/* Relative elevation bar (0m → Mt. Apo 2,954m) */}
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-amber-300 transition-all duration-150"
            style={{ width: `${elevationPercent}%` }}
          />
        </div>

        {/* Coordinates + camera angle */}
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-300">
          <span className="flex min-w-0 items-center gap-1.5 truncate font-mono">
            <Crosshair className="h-3 w-3 shrink-0 text-sky-400/80" />
            <span className="truncate">{formattedCoords}</span>
          </span>
        </div>

        {/* Telemetry footer pills */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-2 text-[10px] font-mono text-slate-400">
          <span className="flex items-center gap-1 rounded-md bg-white/5 px-1.5 py-0.5">
            <Compass className="h-2.5 w-2.5 text-sky-400" />
            {Math.round(pitch)}° tilt / {Math.round(bearing)}°
          </span>
          {contourInterval ? (
            <span className="rounded-md border border-sky-400/25 bg-sky-500/10 px-1.5 py-0.5 text-sky-300">
              Contours {contourInterval}
            </span>
          ) : (
            <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-slate-500">
              Contours Z9+
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

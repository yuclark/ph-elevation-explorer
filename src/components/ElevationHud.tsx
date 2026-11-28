"use client";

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

  const formattedElevation = (() => {
    if (!showTerrain) return "2D";
    if (!cursor || clampedMeters === null) return "—";
    if (clampedMeters < 1) return unit === "ft" ? "0ft" : "0m";
    return formatElevation(clampedMeters, unit);
  })();

  const isSea = showTerrain && cursor !== null && clampedMeters !== null && clampedMeters < 1;

  const formattedCoords = cursor
    ? `${Math.abs(cursor.lat).toFixed(4)}°${cursor.lat >= 0 ? "N" : "S"}  ${Math.abs(
        cursor.lng
      ).toFixed(4)}°${cursor.lng >= 0 ? "E" : "W"}`
    : "Hover terrain for elevation";

  return (
    <div className="pointer-events-auto">
      <div className="atlas-panel rounded-[3px] px-3.5 py-2.5">
        {/* Elevation + Zoom row */}
        <div className="flex items-baseline justify-between gap-6">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#8c877c] uppercase">
              Elev
            </span>
            <span className="font-mono text-[22px] leading-none font-medium tabular-nums text-[#f3ede1]">
              {formattedElevation}
            </span>
            {isSea && (
              <span className="font-mono text-[10px] text-[#7c776d]">SEA</span>
            )}
          </div>

          <div className="flex items-baseline gap-2.5 font-mono text-[11px] tabular-nums text-[#9c968b]">
            <span>
              <span className="text-[#706b62]">Z</span> {zoom.toFixed(1)}
            </span>
            <span>{Math.round(pitch)}°</span>
            <span>{Math.round(bearing)}°</span>
          </div>
        </div>

        {/* Hairline telemetry strip */}
        <div className="mt-2 flex items-center justify-between gap-4 border-t border-[#ede7db]/10 pt-1.5 font-mono text-[10.5px] tabular-nums text-[#938d82]">
          <span>{formattedCoords}</span>
          {contourInterval && (
            <span className="shrink-0 text-[#d4955a]">{contourInterval}</span>
          )}
        </div>
      </div>
    </div>
  );
}

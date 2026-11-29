"use client";

import { ExternalLink, Eye, X } from "lucide-react";
import { formatElevation, type ElevationUnit } from "@/lib/ph-presets";

export interface StreetViewPoint {
  lng: number;
  lat: number;
  elevationMeters: number | null;
  heading: number;
}

interface StreetViewCardProps {
  point: StreetViewPoint;
  unit: ElevationUnit;
  onFlyStreetLevel: (point: StreetViewPoint) => void;
  onClose: () => void;
}

export function getGoogleStreetViewUrl(point: StreetViewPoint): string {
  const safeLat = Number.isFinite(point.lat)
    ? Math.max(-90, Math.min(90, point.lat))
    : 14.5995;
  const safeLng = Number.isFinite(point.lng)
    ? Math.max(-180, Math.min(180, point.lng))
    : 120.9842;
  const safeHeading = Number.isFinite(point.heading) ? Math.round(point.heading) : 0;
  const normalizedHeading = ((safeHeading % 360) + 360) % 360;
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${safeLat.toFixed(
    6
  )},${safeLng.toFixed(6)}&heading=${normalizedHeading}&pitch=0`;
}

export function StreetViewCard({
  point,
  unit,
  onFlyStreetLevel,
  onClose,
}: StreetViewCardProps) {
  const streetViewUrl = getGoogleStreetViewUrl(point);
  const elevLabel =
    point.elevationMeters !== null
      ? formatElevation(Math.max(0, point.elevationMeters), unit)
      : "—";

  const coordsLabel = `${Math.abs(point.lat).toFixed(5)}°${
    point.lat >= 0 ? "N" : "S"
  }  ${Math.abs(point.lng).toFixed(5)}°${point.lng >= 0 ? "E" : "W"}`;

  return (
    <div className="pointer-events-auto w-full max-w-[300px]">
      <div className="atlas-panel rounded-[3px] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.1em] text-[#d4955a] uppercase">
              <Eye className="h-3 w-3 shrink-0" />
              <span>Street View Point</span>
            </div>
            <div className="mt-1 truncate font-mono text-[11px] tabular-nums text-[#ede7db]">
              {coordsLabel}
            </div>
            <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8c877c]">
              Elev {elevLabel} · Heading{" "}
              {(((Math.round(point.heading) % 360) + 360) % 360)}°
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Street View point"
            className="flex h-7 w-7 shrink-0 items-center justify-center text-[#8c877c] transition-colors hover:text-[#ede7db]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onFlyStreetLevel(point)}
            className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-[2px] border border-[#ede7db]/18 bg-[#ede7db]/[0.06] px-2.5 py-1.5 text-[11.5px] font-medium text-[#ede7db] transition-colors hover:bg-[#ede7db]/14 active:bg-[#ede7db]/20"
          >
            3D Street Level
          </button>

          <a
            href={streetViewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-[2px] bg-[#ede7db] px-2.5 py-1.5 text-[11.5px] font-medium text-[#111110] transition-colors hover:bg-[#f7f2e8]"
          >
            <span>360° Pano</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  getActiveContourInterval,
  type BasemapId,
  type ElevationUnit,
} from "@/lib/ph-presets";

interface ControlsPanelProps {
  basemap: BasemapId;
  onChangeBasemap: (basemap: BasemapId) => void;
  unit: ElevationUnit;
  onChangeUnit: (unit: ElevationUnit) => void;
  exaggeration: number;
  onChangeExaggeration: (value: number) => void;
  showContours: boolean;
  onToggleContours: () => void;
  showSpotBadges: boolean;
  onToggleSpotBadges: () => void;
  showTerrain: boolean;
  onToggleTerrain: () => void;
  zoom: number;
  spotBadgeCount: number;
}

export function ControlsPanel({
  basemap,
  onChangeBasemap,
  unit,
  onChangeUnit,
  exaggeration,
  onChangeExaggeration,
  showContours,
  onToggleContours,
  showSpotBadges,
  onToggleSpotBadges,
  showTerrain,
  onToggleTerrain,
  zoom,
  spotBadgeCount,
}: ControlsPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const contourInterval = getActiveContourInterval(zoom, unit);

  return (
    <aside className="pointer-events-auto w-[248px] max-w-[calc(100vw-2rem)]">
      <div className="atlas-panel overflow-hidden rounded-[3px]">
        {/* Header */}
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left transition-colors hover:bg-[#ede7db]/[0.04]"
        >
          <span className="font-mono text-[10.5px] font-medium tracking-[0.12em] text-[#cfc8ba] uppercase">
            Map &amp; Relief
          </span>
          {collapsed ? (
            <ChevronDown className="h-3.5 w-3.5 text-[#8c877c]" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-[#8c877c]" />
          )}
        </button>

        {!collapsed && (
          <div className="divide-y divide-[#ede7db]/10 border-t border-[#ede7db]/10">
            {/* Basemap & Units */}
            <div className="space-y-3 px-3.5 py-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] tracking-[0.06em] text-[#8c877c] uppercase">
                  <span>Basemap</span>
                  <span>{basemap === "dark-topo" ? "Topo" : "Esri"}</span>
                </div>
                <div className="grid grid-cols-2 border border-[#ede7db]/15 bg-[#0c0c0b]/70 p-0.5 rounded-[2px]">
                  <button
                    type="button"
                    onClick={() => onChangeBasemap("dark-topo")}
                    className={`rounded-[1px] py-1 text-[11.5px] font-medium transition-colors ${
                      basemap === "dark-topo"
                        ? "bg-[#ede7db] text-[#111110]"
                        : "text-[#9c968b] hover:text-[#ede7db]"
                    }`}
                  >
                    Dark Topo
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeBasemap("satellite")}
                    className={`rounded-[1px] py-1 text-[11.5px] font-medium transition-colors ${
                      basemap === "satellite"
                        ? "bg-[#ede7db] text-[#111110]"
                        : "text-[#9c968b] hover:text-[#ede7db]"
                    }`}
                  >
                    Satellite
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 font-mono text-[10px] tracking-[0.06em] text-[#8c877c] uppercase">
                  Units
                </div>
                <div className="grid grid-cols-2 border border-[#ede7db]/15 bg-[#0c0c0b]/70 p-0.5 rounded-[2px]">
                  <button
                    type="button"
                    onClick={() => onChangeUnit("m")}
                    className={`rounded-[1px] py-1 text-[11.5px] font-medium transition-colors ${
                      unit === "m"
                        ? "bg-[#ede7db] text-[#111110]"
                        : "text-[#9c968b] hover:text-[#ede7db]"
                    }`}
                  >
                    Meters (m)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeUnit("ft")}
                    className={`rounded-[1px] py-1 text-[11.5px] font-medium transition-colors ${
                      unit === "ft"
                        ? "bg-[#ede7db] text-[#111110]"
                        : "text-[#9c968b] hover:text-[#ede7db]"
                    }`}
                  >
                    Feet (ft)
                  </button>
                </div>
              </div>
            </div>

            {/* Vertical Exaggeration */}
            <div className="px-3.5 py-3">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="font-mono text-[10px] tracking-[0.06em] text-[#8c877c] uppercase">
                  Vertical Scale
                </span>
                <span className="font-mono text-xs font-medium tabular-nums text-[#d4955a]">
                  {exaggeration.toFixed(1)}×
                </span>
              </div>
              <input
                type="range"
                min={1.0}
                max={3.0}
                step={0.1}
                value={exaggeration}
                disabled={!showTerrain}
                onChange={(e) => onChangeExaggeration(Number.parseFloat(e.target.value))}
                aria-label="3D vertical exaggeration"
                className="relief-slider w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
              />
              <div className="mt-1.5 flex justify-between font-mono text-[9.5px] tabular-nums text-[#706b62]">
                <span>1.0×</span>
                <span>1.5×</span>
                <span>2.0×</span>
                <span>3.0×</span>
              </div>
            </div>

            {/* Layer checklist */}
            <div className="px-3.5 py-2.5">
              <div className="mb-1.5 font-mono text-[10px] tracking-[0.06em] text-[#8c877c] uppercase">
                Overlays
              </div>
              <div className="space-y-0.5">
                <LayerRow
                  label="Contour Lines"
                  meta={contourInterval ?? "Z9+"}
                  checked={showContours}
                  onToggle={onToggleContours}
                />
                <LayerRow
                  label="Spot Heights"
                  meta={
                    zoom >= 11
                      ? showTerrain
                        ? `${spotBadgeCount} pts`
                        : "Off"
                      : "Z11+"
                  }
                  checked={showSpotBadges}
                  onToggle={onToggleSpotBadges}
                />
                <LayerRow
                  label="3D Relief"
                  meta="Terrarium"
                  checked={showTerrain}
                  onToggle={onToggleTerrain}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

interface LayerRowProps {
  label: string;
  meta: string;
  checked: boolean;
  onToggle: () => void;
}

function LayerRow({ label, meta, checked, onToggle }: LayerRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-2 rounded-[2px] px-1 py-1.5 text-left transition-colors hover:bg-[#ede7db]/[0.05]"
    >
      <span className="flex items-center gap-2.5">
        <span
          className={`flex h-3 w-3 shrink-0 items-center justify-center border transition-colors ${
            checked
              ? "border-[#d4955a] bg-[#d4955a]"
              : "border-[#ede7db]/30 bg-transparent"
          }`}
        >
          {checked && <span className="h-1.5 w-1.5 bg-[#111110]" />}
        </span>
        <span
          className={`text-[12.5px] transition-colors ${
            checked ? "text-[#ede7db]" : "text-[#7d786e]"
          }`}
        >
          {label}
        </span>
      </span>
      <span className="font-mono text-[10px] tabular-nums text-[#8c877c]">{meta}</span>
    </button>
  );
}

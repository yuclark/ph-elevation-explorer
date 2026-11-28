"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Map as MapIcon,
  Mountain,
  Ruler,
  Satellite,
  SlidersHorizontal,
  Triangle,
} from "lucide-react";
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
    <aside className="pointer-events-auto w-72 max-w-[calc(100vw-2rem)]">
      <div className="glass-panel overflow-hidden rounded-2xl shadow-2xl">
        {/* Header */}
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-white/5"
        >
          <span className="flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-slate-200 uppercase">
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
            Terrain Controls
          </span>
          {collapsed ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {!collapsed && (
          <div className="space-y-4 border-t border-white/8 px-4 py-3.5">
            {/* Basemap Switcher */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>Basemap</span>
                <span className="text-[10px] text-slate-500">
                  {basemap === "dark-topo" ? "Dark Topographic" : "ESRI Imagery"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/60 p-1">
                <button
                  type="button"
                  onClick={() => onChangeBasemap("dark-topo")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    basemap === "dark-topo"
                      ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  Dark Topo
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBasemap("satellite")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    basemap === "satellite"
                      ? "bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Satellite className="h-3.5 w-3.5" />
                  Satellite
                </button>
              </div>
            </div>

            {/* Unit Toggle */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Ruler className="h-3 w-3 text-sky-400" />
                  Elevation Units
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/60 p-1">
                <button
                  type="button"
                  onClick={() => onChangeUnit("m")}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    unit === "m"
                      ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Meters (m)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeUnit("ft")}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    unit === "ft"
                      ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Feet (ft)
                </button>
              </div>
            </div>

            {/* 3D Exaggeration Slider */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium">
                <span className="text-slate-400">3D Exaggeration</span>
                <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-sky-300">
                  {exaggeration.toFixed(1)}x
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
                className="terrain-slider w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                <span>1.0x</span>
                <span>1.5x</span>
                <span>2.0x</span>
                <span>3.0x</span>
              </div>
            </div>

            {/* Layer Toggles */}
            <div className="space-y-1.5">
              <div className="mb-1 text-[11px] font-medium text-slate-400">Layers</div>

              <ToggleRow
                icon={<Layers className="h-3.5 w-3.5" />}
                label="Contour Lines"
                sublabel={
                  contourInterval ? `Active: ${contourInterval}` : "Visible at zoom ≥ 9"
                }
                checked={showContours}
                onToggle={onToggleContours}
              />

              <ToggleRow
                icon={<Triangle className="h-3.5 w-3.5" />}
                label="Spot-Height Badges"
                sublabel={
                  zoom >= 11
                    ? showTerrain
                      ? `${spotBadgeCount} local peaks shown`
                      : "Enable 3D terrain"
                    : "Activates at zoom ≥ 11"
                }
                checked={showSpotBadges}
                onToggle={onToggleSpotBadges}
              />

              <ToggleRow
                icon={<Mountain className="h-3.5 w-3.5" />}
                label="3D Terrain"
                sublabel="AWS Terrarium DEM"
                checked={showTerrain}
                onToggle={onToggleTerrain}
              />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

interface ToggleRowProps {
  icon: React.ReactNode;
  label: string;
  sublabel: string;
  checked: boolean;
  onToggle: () => void;
}

function ToggleRow({ icon, label, sublabel, checked, onToggle }: ToggleRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`shrink-0 transition-colors ${
            checked ? "text-sky-400" : "text-slate-500"
          }`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <div className="truncate text-xs font-medium text-slate-100">{label}</div>
          <div className="truncate text-[10px] text-slate-400">{sublabel}</div>
        </div>
      </div>

      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? "bg-sky-500" : "bg-slate-700"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-4.5" : "translate-x-1"
          }`}
        />
      </span>
    </button>
  );
}

"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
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
  showBuildings: boolean;
  onToggleBuildings: () => void;
  clickablePlaces: boolean;
  onToggleClickablePlaces: () => void;
  barangaysOnly: boolean;
  onToggleBarangaysOnly: () => void;
  showCoastDistance: boolean;
  coastIndexReady: boolean;
  onToggleCoastDistance: () => void;
  zoom: number;
  spotBadgeCount: number;
  officialBarangayCount: number;
  officialBarangaysLoading: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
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
  showBuildings,
  onToggleBuildings,
  clickablePlaces,
  onToggleClickablePlaces,
  barangaysOnly,
  onToggleBarangaysOnly,
  showCoastDistance,
  coastIndexReady,
  onToggleCoastDistance,
  zoom,
  spotBadgeCount,
  officialBarangayCount,
  officialBarangaysLoading,
  mobileOpen,
  onCloseMobile,
}: ControlsPanelProps) {
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const contourInterval = getActiveContourInterval(zoom, unit);

  return (
    <aside
      className={`pointer-events-auto w-full sm:w-[248px] ${
        mobileOpen ? "block" : "hidden sm:block"
      }`}
    >
      <div className="atlas-panel max-h-[62dvh] overflow-y-auto rounded-[3px] sm:max-h-none sm:overflow-hidden">
        {/* Header: desktop collapses inline, mobile shows close button */}
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => setDesktopCollapsed((prev) => !prev)}
            className="hidden w-full items-center justify-between text-left transition-colors sm:flex"
          >
            <span className="font-mono text-[10.5px] font-medium tracking-[0.12em] text-[#cfc8ba] uppercase">
              Map &amp; Relief
            </span>
            {desktopCollapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#8c877c]" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-[#8c877c]" />
            )}
          </button>

          <div className="flex w-full items-center justify-between sm:hidden">
            <span className="font-mono text-[10.5px] font-medium tracking-[0.12em] text-[#cfc8ba] uppercase">
              Map &amp; Relief
            </span>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close map controls"
              className="flex h-7 w-7 items-center justify-center text-[#9c968b] active:text-[#ede7db]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body: always shown when mobile drawer is open; respects desktop collapse */}
        <div
          className={`divide-y divide-[#ede7db]/10 border-t border-[#ede7db]/10 ${
            desktopCollapsed ? "sm:hidden" : ""
          }`}
        >
          {/* Basemap & Units (2-column compact grid on mobile for thumb speed) */}
          <div className="grid grid-cols-1 gap-3 px-3.5 py-3">
            <div>
              <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] tracking-[0.06em] text-[#8c877c] uppercase">
                <span>Basemap</span>
                <span>{basemap === "dark-topo" ? "Topo" : "Esri"}</span>
              </div>
              <div className="grid grid-cols-2 rounded-[2px] border border-[#ede7db]/15 bg-[#0c0c0b]/70 p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeBasemap("dark-topo")}
                  className={`min-h-[36px] rounded-[1px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 sm:text-[11.5px] ${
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
                  className={`min-h-[36px] rounded-[1px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 sm:text-[11.5px] ${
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
              <div className="grid grid-cols-2 rounded-[2px] border border-[#ede7db]/15 bg-[#0c0c0b]/70 p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeUnit("m")}
                  className={`min-h-[36px] rounded-[1px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 sm:text-[11.5px] ${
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
                  className={`min-h-[36px] rounded-[1px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 sm:text-[11.5px] ${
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
            <div className="mb-2.5 flex items-baseline justify-between sm:mb-2">
              <span className="font-mono text-[10px] tracking-[0.06em] text-[#8c877c] uppercase">
                Vertical Scale
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-[#d4955a]">
                {exaggeration.toFixed(1)}×
              </span>
            </div>
            <div className="py-1 sm:py-0">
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
            </div>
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
              <LayerRow
                label="3D Buildings"
                meta={zoom >= 13.5 ? "OSM" : "Z13.5+"}
                checked={showBuildings}
                onToggle={onToggleBuildings}
              />
              <LayerRow
                label="Clickable Places"
                meta={
                  !clickablePlaces
                    ? "Off"
                    : barangaysOnly
                    ? "Barangays"
                    : zoom >= 11.2
                    ? "All · Brgy"
                    : zoom >= 8.2
                    ? "Cities · Towns"
                    : "Provinces"
                }
                checked={clickablePlaces}
                onToggle={onToggleClickablePlaces}
              />
              <LayerRow
                label="Barangays Only"
                meta={
                  !clickablePlaces || !barangaysOnly
                    ? "Off"
                    : zoom < 10.5
                    ? "Z10.5+"
                    : officialBarangaysLoading
                    ? "Loading…"
                    : `${officialBarangayCount} official`
                }
                checked={clickablePlaces && barangaysOnly}
                onToggle={onToggleBarangaysOnly}
              />
              <LayerRow
                label="Coast Distance"
                meta={
                  !showCoastDistance
                    ? "Off"
                    : coastIndexReady
                    ? "Nearest Sea"
                    : "Loading…"
                }
                checked={showCoastDistance}
                onToggle={onToggleCoastDistance}
              />
            </div>
          </div>
        </div>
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
      className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-[2px] px-1 py-2 text-left transition-colors hover:bg-[#ede7db]/[0.05] active:bg-[#ede7db]/[0.09] sm:min-h-0 sm:py-1.5"
    >
      <span className="flex items-center gap-2.5">
        <span
          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center border transition-colors sm:h-3 sm:w-3 ${
            checked
              ? "border-[#d4955a] bg-[#d4955a]"
              : "border-[#ede7db]/30 bg-transparent"
          }`}
        >
          {checked && <span className="h-1.5 w-1.5 bg-[#111110]" />}
        </span>
        <span
          className={`text-[13px] transition-colors sm:text-[12.5px] ${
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

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  Flame,
  Footprints,
  HelpCircle,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  getActiveContourInterval,
  METERS_TO_FEET,
  type AnalysisMode,
  type BasemapId,
  type ElevationUnit,
  type FloodSubMode,
  type PlaceLabelsMode,
  type TemperatureUnit,
} from "@/lib/ph-presets";
import {
  FLOOD_DISCLAIMER,
  FLOOD_MAX_DEPTH_M,
  FLOOD_MIN_DEPTH_M,
  FLOOD_WATER_PRESETS,
} from "@/lib/flood-overlay";
import { formatTemperature } from "@/lib/urban-heat";

export type { PlaceLabelsMode };

const AUTO_MINIMIZE_MS = 10_000;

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
  placeLabelsMode: PlaceLabelsMode;
  onChangePlaceLabelsMode: (mode: PlaceLabelsMode) => void;
  onFitAllProvinces: () => void;
  onZoomToBarangays: () => void;
  showCoastDistance: boolean;
  coastIndexReady: boolean;
  onToggleCoastDistance: () => void;
  zoom: number;
  spotBadgeCount: number;
  officialCityCount: number;
  officialCitiesLoading: boolean;
  officialBarangayCount: number;
  officialBarangaysLoading: boolean;
  analysisMode: AnalysisMode;
  onChangeAnalysisMode: (mode: AnalysisMode) => void;
  floodSubMode: FloodSubMode;
  onChangeFloodSubMode: (subMode: FloodSubMode) => void;
  floodDepthMeters: number;
  onChangeFloodDepthMeters: (depth: number) => void;
  overlayOpacity: number;
  onChangeOverlayOpacity: (opacity: number) => void;
  tempUnit: TemperatureUnit;
  onChangeTempUnit: (unit: TemperatureUnit) => void;
  onZoomToStreetAnalysis: () => void;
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
  placeLabelsMode,
  onChangePlaceLabelsMode,
  onFitAllProvinces,
  onZoomToBarangays,
  showCoastDistance,
  coastIndexReady,
  onToggleCoastDistance,
  zoom,
  spotBadgeCount,
  officialCityCount,
  officialCitiesLoading,
  officialBarangayCount,
  officialBarangaysLoading,
  analysisMode,
  onChangeAnalysisMode,
  floodSubMode,
  onChangeFloodSubMode,
  floodDepthMeters,
  onChangeFloodDepthMeters,
  overlayOpacity,
  onChangeOverlayOpacity,
  tempUnit,
  onChangeTempUnit,
  onZoomToStreetAnalysis,
  mobileOpen,
  onCloseMobile,
}: ControlsPanelProps) {
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const isHoveredRef = useRef(false);
  const idleTimerRef = useRef<number | null>(null);
  const contourInterval = getActiveContourInterval(zoom, unit);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleAutoMinimize = useCallback(() => {
    clearIdleTimer();
    if (isHoveredRef.current || showTips) return;
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null;
      if (isHoveredRef.current) return;
      if (window.innerWidth >= 640) {
        setDesktopCollapsed(true);
      } else {
        onCloseMobile();
      }
    }, AUTO_MINIMIZE_MS);
  }, [clearIdleTimer, onCloseMobile, showTips]);

  // Auto-minimize after 10s of inactivity when open (pauses while hovering or viewing tips)
  useEffect(() => {
    const isDesktop = typeof window !== "undefined" && window.innerWidth >= 640;
    const isExpanded = isDesktop ? !desktopCollapsed : mobileOpen;
    if (!isExpanded || showTips) {
      clearIdleTimer();
      return;
    }
    scheduleAutoMinimize();
    return clearIdleTimer;
  }, [desktopCollapsed, mobileOpen, showTips, clearIdleTimer, scheduleAutoMinimize]);

  const handleUserInteraction = useCallback(() => {
    scheduleAutoMinimize();
  }, [scheduleAutoMinimize]);

  return (
    <aside
      onMouseEnter={() => {
        isHoveredRef.current = true;
        clearIdleTimer();
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
        if (!desktopCollapsed && !showTips) {
          scheduleAutoMinimize();
        }
      }}
      onPointerDown={handleUserInteraction}
      onClick={handleUserInteraction}
      onKeyDown={handleUserInteraction}
      className={`pointer-events-auto w-full sm:w-[258px] ${
        mobileOpen ? "block" : "hidden sm:block"
      }`}
    >
      <div className="atlas-panel max-h-[62dvh] overflow-y-auto rounded-[6px] sm:max-h-[calc(100dvh-20rem)] sm:overflow-y-auto">
        {/* Header: clean sentence-case, collapses cleanly to compact bar */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => setDesktopCollapsed((prev) => !prev)}
            className="hidden flex-1 items-center justify-between text-left transition-colors sm:flex"
          >
            <span className="flex items-center gap-2 text-[12.5px] font-semibold text-[#ede7db]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#d4955a]" />
              <span>Map controls</span>
            </span>
            {desktopCollapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#8c877c]" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-[#8c877c]" />
            )}
          </button>

          <span className="flex items-center gap-2 text-[12.5px] font-semibold text-[#ede7db] sm:hidden">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#d4955a]" />
            <span>Map controls</span>
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setDesktopCollapsed(false);
                setShowTips((prev) => !prev);
              }}
              aria-label="Toggle map tips"
              aria-expanded={showTips}
              title="Quick map guide"
              className={`flex h-7 w-7 items-center justify-center rounded-[4px] transition-colors sm:h-6 sm:w-6 ${
                showTips
                  ? "bg-[#d4955a]/20 text-[#d4955a]"
                  : "text-[#8c877c] hover:text-[#ede7db]"
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close map controls"
              className="flex h-7 w-7 items-center justify-center text-[#9c968b] active:text-[#ede7db] sm:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Optional Quick Guide box */}
        {showTips && (
          <div className="border-t border-[#ede7db]/10 bg-[#0d0d0c]/85 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[#cfc8ba]">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#d4955a]">
              <span>Quick guide</span>
              <button
                type="button"
                onClick={() => setShowTips(false)}
                className="font-normal text-[#8c877c] hover:text-[#ede7db]"
              >
                Hide
              </button>
            </div>
            <ul className="space-y-1.5 text-[11.5px] text-[#b4aea2]">
              <li>
                <span className="font-medium text-[#ede7db]">Click any place name</span> to
                highlight its boundary and browse its towns or barangays.
              </li>
              <li>
                <span className="font-medium text-[#ede7db]">Barangays mode</span> shows only
                official PSA barangays (no subdivisions or puroks).
              </li>
              <li>
                <span className="font-medium text-[#ede7db]">Double-click anywhere</span> to hold
                its elevation &amp; sea distance, then click Street to open Street View directly.
              </li>
              <li>
                <span className="font-medium text-[#ede7db]">Live GPS</span> tracks your position
                and detects your current barangay.
              </li>
            </ul>
          </div>
        )}

        {/* Body: always shown when mobile drawer is open; respects desktop collapse */}
        <div
          className={`divide-y divide-[#ede7db]/8 border-t border-[#ede7db]/10 ${
            desktopCollapsed ? "sm:hidden" : ""
          }`}
        >
          {/* Map style & Units */}
          <div className="grid grid-cols-1 gap-3 px-3.5 py-3">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-medium text-[#9c968b]">
                <span>Map style</span>
              </div>
              <div className="grid grid-cols-2 rounded-[5px] border border-[#ede7db]/12 bg-[#0c0c0b]/75 p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeBasemap("dark-topo")}
                  className={`min-h-[34px] rounded-[4px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 ${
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
                  className={`min-h-[34px] rounded-[4px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 ${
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
              <div className="mb-1.5 text-[11.5px] font-medium text-[#9c968b]">Units</div>
              <div className="grid grid-cols-2 rounded-[5px] border border-[#ede7db]/12 bg-[#0c0c0b]/75 p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeUnit("m")}
                  className={`min-h-[34px] rounded-[4px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 ${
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
                  className={`min-h-[34px] rounded-[4px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 ${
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

          {/* Mutually exclusive Environmental Analysis switcher (Off / Flood / Heat / Walk) */}
          <div className="px-3.5 py-3">
            <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
              <span className="font-medium text-[#9c968b]">Analysis</span>
              <span className="text-[11px] font-medium text-[#d4955a]">
                {analysisMode === "flood"
                  ? floodSubMode === "rise"
                    ? "Inundation sim"
                    : "Flood index"
                  : analysisMode === "heat"
                  ? "Thermal relief"
                  : analysisMode === "walk"
                  ? "Slope & shade"
                  : "Off"}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label="Environmental analysis overlay"
              className="grid grid-cols-4 gap-0.5 rounded-[5px] border border-[#ede7db]/12 bg-[#0c0c0b]/75 p-0.5"
            >
              {(
                [
                  { id: "off", label: "Off", icon: null },
                  { id: "flood", label: "Flood", icon: Droplets },
                  { id: "heat", label: "Heat", icon: Flame },
                  { id: "walk", label: "Walk", icon: Footprints },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = analysisMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeAnalysisMode(opt.id)}
                    className={`flex min-h-[34px] items-center justify-center gap-1 rounded-[4px] py-1.5 text-[11.5px] font-medium transition-colors sm:min-h-0 sm:py-1 ${
                      active
                        ? "bg-[#ede7db] text-[#111110]"
                        : "text-[#9c968b] hover:text-[#ede7db]"
                    }`}
                  >
                    {Icon && <Icon className="h-3 w-3 shrink-0" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Contextual Flood-Aware sub-controls */}
            {analysisMode === "flood" && (
              <div className="mt-2.5 space-y-2.5 border-t border-[#ede7db]/8 pt-2.5">
                <div className="grid grid-cols-2 gap-0.5 rounded-[5px] border border-[#ede7db]/12 bg-[#0c0c0b]/75 p-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeFloodSubMode("rise")}
                    className={`min-h-[30px] rounded-[4px] py-1 text-[11px] font-medium transition-colors sm:min-h-0 ${
                      floodSubMode === "rise"
                        ? "bg-[#d4955a] text-[#111110]"
                        : "text-[#9c968b] hover:text-[#ede7db]"
                    }`}
                  >
                    Water Rise
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeFloodSubMode("susceptibility")}
                    className={`min-h-[30px] rounded-[4px] py-1 text-[11px] font-medium transition-colors sm:min-h-0 ${
                      floodSubMode === "susceptibility"
                        ? "bg-[#d4955a] text-[#111110]"
                        : "text-[#9c968b] hover:text-[#ede7db]"
                    }`}
                  >
                    Susceptibility
                  </button>
                </div>

                {floodSubMode === "rise" ? (
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[11px] text-[#9c968b]">Water level</span>
                      <span className="text-[12px] font-semibold tabular-nums text-[#6ad4ea]">
                        +{floodDepthMeters.toFixed(1)} m
                        {unit === "ft" && (
                          <span className="ml-1 text-[10.5px] font-normal text-[#8c877c]">
                            ({(floodDepthMeters * METERS_TO_FEET).toFixed(1)} ft)
                          </span>
                        )}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={FLOOD_MIN_DEPTH_M}
                      max={FLOOD_MAX_DEPTH_M}
                      step={0.1}
                      value={floodDepthMeters}
                      onChange={(e) => {
                        handleUserInteraction();
                        onChangeFloodDepthMeters(Number.parseFloat(e.target.value));
                      }}
                      aria-label="Simulated flood water level in meters"
                      className="relief-slider w-full cursor-pointer"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {FLOOD_WATER_PRESETS.map((preset) => {
                        const isSelected = Math.abs(floodDepthMeters - preset.depthMeters) < 0.05;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => onChangeFloodDepthMeters(preset.depthMeters)}
                            title={`${preset.label} — ${preset.caption}`}
                            className={`rounded-[3px] border px-1 py-1 text-center transition-colors ${
                              isSelected
                                ? "border-[#6ad4ea]/70 bg-[#3698c4]/25 text-[#eef8fc]"
                                : "border-[#ede7db]/12 bg-[#0c0c0b]/60 text-[#9c968b] hover:border-[#ede7db]/25 hover:text-[#ede7db]"
                            }`}
                          >
                            <span className="block text-[10.5px] font-semibold tabular-nums">
                              {preset.label}
                            </span>
                            <span className="block truncate text-[8.5px] text-[#8c877c]">
                              {preset.caption.split("/")[0]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div>
                      <div
                        className="h-1.5 w-full rounded-[2px]"
                        style={{
                          background:
                            "linear-gradient(90deg, rgba(76,214,236,0.75) 0%, rgba(36,152,232,0.88) 45%, rgba(30,84,206,0.92) 78%, rgba(26,38,136,0.95) 100%)",
                        }}
                      />
                      <div className="mt-1 flex justify-between text-[9.5px] tabular-nums text-[#8c877c]">
                        <span>Shallow</span>
                        <span>Moderate</span>
                        <span>Deep surge</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-3 gap-1 text-center text-[10px]">
                      <div className="rounded-[3px] border border-[#d9a02e]/35 bg-[#d9a02e]/15 py-1 text-[#ebd089]">
                        Low
                      </div>
                      <div className="rounded-[3px] border border-[#ea6824]/45 bg-[#ea6824]/20 py-1 text-[#f4b084]">
                        Medium
                      </div>
                      <div className="rounded-[3px] border border-[#dc3030]/55 bg-[#dc3030]/25 py-1 text-[#f59c9c]">
                        High
                      </div>
                    </div>
                    <p className="text-[10px] leading-snug text-[#8c877c]">
                      Low elevation + flat slope + concave basin runoff index
                    </p>
                  </div>
                )}

                <OverlayOpacitySlider
                  value={overlayOpacity}
                  onChange={(val) => {
                    handleUserInteraction();
                    onChangeOverlayOpacity(val);
                  }}
                />

                <p className="text-[9.5px] leading-snug text-[#7c776d]">
                  {FLOOD_DISCLAIMER}
                </p>
              </div>
            )}

            {/* Contextual Urban Heat sub-controls */}
            {analysisMode === "heat" && (
              <div className="mt-2.5 space-y-2.5 border-t border-[#ede7db]/8 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#9c968b]">Thermal scale</span>
                  <div className="inline-flex rounded-[4px] border border-[#ede7db]/14 bg-[#0c0c0b]/75 p-0.5 text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => onChangeTempUnit("c")}
                      className={`rounded-[3px] px-1.5 py-0.5 font-medium transition-colors ${
                        tempUnit === "c"
                          ? "bg-[#ede7db] text-[#111110]"
                          : "text-[#9c968b] hover:text-[#ede7db]"
                      }`}
                    >
                      °C
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTempUnit("f")}
                      className={`rounded-[3px] px-1.5 py-0.5 font-medium transition-colors ${
                        tempUnit === "f"
                          ? "bg-[#ede7db] text-[#111110]"
                          : "text-[#9c968b] hover:text-[#ede7db]"
                      }`}
                    >
                      °F
                    </button>
                  </div>
                </div>

                <div>
                  <div
                    className="h-1.5 w-full rounded-[2px]"
                    style={{
                      background:
                        "linear-gradient(90deg, #3670b0 0%, #4aa29e 22%, #7eb272 42%, #deb854 60%, #e8843a 76%, #dc4c36 90%, #b22244 100%)",
                    }}
                  />
                  <div className="mt-1 flex justify-between text-[9.5px] tabular-nums text-[#8c877c]">
                    <span>{formatTemperature(16, tempUnit, 0)}</span>
                    <span>{formatTemperature(26, tempUnit, 0)}</span>
                    <span>{formatTemperature(34, tempUnit, 0)}</span>
                    <span>{formatTemperature(42, tempUnit, 0)}+</span>
                  </div>
                </div>

                <OverlayOpacitySlider
                  value={overlayOpacity}
                  onChange={(val) => {
                    handleUserInteraction();
                    onChangeOverlayOpacity(val);
                  }}
                />

                <p className="text-[10px] leading-snug text-[#8c877c]">
                  Live Open-Meteo baseline + −6.5°C/km terrain cooling &amp; warm 3D building tint at z13.5+.
                </p>
              </div>
            )}

            {/* Contextual Walkability sub-controls */}
            {analysisMode === "walk" && (
              <div className="mt-2.5 space-y-2.5 border-t border-[#ede7db]/8 pt-2.5">
                <div>
                  <div className="mb-1 text-[11px] text-[#9c968b]">Walking slope grade</div>
                  <div className="grid grid-cols-4 gap-1 text-center text-[9.5px] tabular-nums">
                    <div className="rounded-[3px] border border-[#4ab280]/40 bg-[#4ab280]/18 py-1 text-[#9de3be]">
                      &lt;3%
                    </div>
                    <div className="rounded-[3px] border border-[#d6b256]/40 bg-[#d6b256]/18 py-1 text-[#ebd28e]">
                      3–8%
                    </div>
                    <div className="rounded-[3px] border border-[#e27a3a]/45 bg-[#e27a3a]/20 py-1 text-[#f3b58c]">
                      8–15%
                    </div>
                    <div className="rounded-[3px] border border-[#d0423e]/50 bg-[#d0423e]/22 py-1 text-[#f29d9a]">
                      &gt;15%
                    </div>
                  </div>
                </div>

                <OverlayOpacitySlider
                  value={overlayOpacity}
                  onChange={(val) => {
                    handleUserInteraction();
                    onChangeOverlayOpacity(val);
                  }}
                />

                <div className="flex items-center justify-between gap-2 text-[10px] leading-snug text-[#8c877c]">
                  {zoom < 13.5 ? (
                    <>
                      <span>Zoom to z13.5+ for street &amp; shade score</span>
                      <button
                        type="button"
                        onClick={onZoomToStreetAnalysis}
                        className="shrink-0 font-medium text-[#d4955a] underline-offset-2 hover:underline"
                      >
                        Zoom in
                      </button>
                    </>
                  ) : (
                    <span>Green parks, paths &amp; 3D block shade active</span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Place Labels balanced 2x2 selector (All / Provinces / Cities / Barangays) */}
          <div className="px-3.5 py-3">
            <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
              <span className="font-medium text-[#9c968b]">Place labels</span>
              <span className="text-[11px] font-medium text-[#d4955a]">
                {placeLabelsMode === "provinces"
                  ? "83 provinces"
                  : placeLabelsMode === "cities"
                  ? `${officialCityCount || 149} cities`
                  : placeLabelsMode === "barangays"
                  ? "PSA official"
                  : "All places"}
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Place labels mode"
              className="grid grid-cols-2 gap-0.5 rounded-[5px] border border-[#ede7db]/12 bg-[#0c0c0b]/75 p-0.5"
            >
              {(
                [
                  { id: "all", label: "All" },
                  { id: "provinces", label: "Provinces" },
                  { id: "cities", label: "Cities" },
                  { id: "barangays", label: "Barangays" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={placeLabelsMode === option.id}
                  onClick={() => onChangePlaceLabelsMode(option.id)}
                  className={`min-h-[34px] rounded-[4px] py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:py-1 ${
                    placeLabelsMode === option.id
                      ? "bg-[#ede7db] text-[#111110]"
                      : "text-[#9c968b] hover:text-[#ede7db]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] leading-snug text-[#8c877c]">
              {placeLabelsMode === "provinces" ? (
                <>
                  <span>All provinces shown at full zoom out</span>
                  <button
                    type="button"
                    onClick={onFitAllProvinces}
                    className="shrink-0 font-medium text-[#d4955a] underline-offset-2 hover:underline"
                  >
                    Fit all
                  </button>
                </>
              ) : placeLabelsMode === "cities" ? (
                officialCitiesLoading ? (
                  <span>Loading official PSA cities…</span>
                ) : (
                  <span>Official Philippine cities only</span>
                )
              ) : placeLabelsMode === "barangays" ? (
                zoom < 10.5 ? (
                  <>
                    <span>Zoom in to view official barangays</span>
                    <button
                      type="button"
                      onClick={onZoomToBarangays}
                      className="shrink-0 font-medium text-[#d4955a] underline-offset-2 hover:underline"
                    >
                      Zoom in
                    </button>
                  </>
                ) : officialBarangaysLoading ? (
                  <span>Loading official PSA barangays…</span>
                ) : (
                  <span>{officialBarangayCount} official barangays in view</span>
                )
              ) : (
                <span>Click any name to highlight its boundary</span>
              )}
            </div>
          </div>

          {/* Vertical Exaggeration */}
          <div className="px-3.5 py-3">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-[11.5px] font-medium text-[#9c968b]">Terrain height</span>
              <span className="text-[12px] font-semibold tabular-nums text-[#d4955a]">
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
            <div className="mt-1.5 flex justify-between text-[10.5px] tabular-nums text-[#706b62]">
              <span>1.0× True</span>
              <span>1.5×</span>
              <span>2.0×</span>
              <span>3.0× Steep</span>
            </div>
          </div>

          {/* Layer checklist */}
          <div className="px-3.5 py-2.5">
            <div className="mb-1.5 text-[11.5px] font-medium text-[#9c968b]">Layers</div>
            <div className="space-y-0.5">
              <LayerRow
                label="3D Terrain"
                meta={showTerrain ? "On" : "Flat 2D"}
                title="Toggle 3D elevation relief"
                checked={showTerrain}
                onToggle={onToggleTerrain}
              />
              <LayerRow
                label="Contour Lines"
                meta={contourInterval ?? "Zoom in"}
                title="Elevation contour lines (visible from zoom 9+)"
                checked={showContours}
                onToggle={onToggleContours}
              />
              <LayerRow
                label="Peak Heights"
                meta={
                  zoom >= 11
                    ? showTerrain
                      ? `${spotBadgeCount} shown`
                      : "Needs 3D"
                    : "Zoom in"
                }
                title="Local high-point elevation badges (visible from zoom 11+)"
                checked={showSpotBadges}
                onToggle={onToggleSpotBadges}
              />
              <LayerRow
                label="3D Buildings"
                meta={zoom >= 13.5 ? "On" : "Zoom in"}
                title="3D extruded building footprints (visible from zoom 13.5+)"
                checked={showBuildings}
                onToggle={onToggleBuildings}
              />
              <LayerRow
                label="Distance to Coast"
                meta={
                  !showCoastDistance
                    ? "Off"
                    : coastIndexReady
                    ? "Live"
                    : "Loading…"
                }
                title="Show live distance to the nearest Philippine shoreline"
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

function OverlayOpacitySlider({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-[10.5px]">
        <span className="text-[#9c968b]">Overlay opacity</span>
        <span className="font-medium tabular-nums text-[#cfc8ba]">
          {Math.round(value * 100)}%
        </span>
      </div>
      <input
        type="range"
        min={0.2}
        max={1.0}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        aria-label="Analysis overlay opacity"
        className="relief-slider w-full cursor-pointer"
      />
    </div>
  );
}

interface LayerRowProps {
  label: string;
  meta: string;
  title?: string;
  checked: boolean;
  onToggle: () => void;
}

function LayerRow({ label, meta, title, checked, onToggle }: LayerRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={onToggle}
      className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-[4px] px-1.5 py-1.5 text-left transition-colors hover:bg-[#ede7db]/[0.05] active:bg-[#ede7db]/[0.09] sm:min-h-0"
    >
      <span className="flex items-center gap-2.5">
        <span
          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border transition-colors ${
            checked
              ? "border-[#d4955a] bg-[#d4955a]"
              : "border-[#ede7db]/30 bg-transparent"
          }`}
        >
          {checked && <span className="h-1.5 w-1.5 rounded-[1px] bg-[#111110]" />}
        </span>
        <span
          className={`text-[12.5px] font-medium transition-colors ${
            checked ? "text-[#ede7db]" : "text-[#7d786e]"
          }`}
        >
          {label}
        </span>
      </span>
      <span className="text-[11px] tabular-nums text-[#8c877c]">{meta}</span>
    </button>
  );
}

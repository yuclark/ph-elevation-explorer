"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import {
  formatPlaceTierLabel,
  type ParentRegionChip,
  type ResolvedPlaceBoundary,
} from "@/lib/place-boundaries";
import type { AnalysisMode, TemperatureUnit } from "@/lib/ph-presets";
import type { FloodExposureAssessment } from "@/lib/flood-overlay";
import { formatTemperature } from "@/lib/urban-heat";
import type { WeatherSnapshot } from "@/lib/weather-client";
import type { HudHeatSummary } from "./ElevationHud";
import type {
  DistrictSubdivisionGroup,
  SubdivisionItem,
  SubdivisionListResult,
} from "@/lib/psgc-boundaries";
import type { DistrictSchemeKind, SubdivisionViewMode } from "@/lib/subdivision-map";
import { formatPopulation } from "@/lib/ph-population";
import { copyCurrentUrlToClipboard } from "@/lib/url-state";

export interface SubdivisionPanelState {
  parentBoundary: ResolvedPlaceBoundary;
  status: "loading" | "ready" | "error";
  list: SubdivisionListResult | null;
  activeChildCode: string | null;
  activeChildName: string | null;
  activeChildIsDistrict?: boolean;
  activeChildPopulation?: number | null;
  activeDistrictGroup?: DistrictSubdivisionGroup | null;
  activeDistrictBoundary?: ResolvedPlaceBoundary | null;
  districtBarangaysStatus?: "idle" | "loading" | "ready" | "error";
  districtBarangays?: SubdivisionItem[];
  districtSpecialAreas?: SubdivisionItem[];
  errorMessage?: string;
}

interface SubdivisionSidebarProps {
  panel: SubdivisionPanelState;
  activeBoundary: ResolvedPlaceBoundary | null;
  showSubdivisionMap: boolean;
  onToggleSubdivisionMap: () => void;
  subdivisionViewMode: SubdivisionViewMode;
  onChangeSubdivisionViewMode: (mode: SubdivisionViewMode) => void;
  subdivisionMapLoading?: boolean;
  colorByGroupCode: Record<string, string>;
  onSelectItem: (item: SubdivisionItem, list: SubdivisionListResult) => void;
  onSelectDistrict: (group: DistrictSubdivisionGroup, list: SubdivisionListResult) => void;
  onClearDistrict: () => void;
  onFocusDistrict: () => void;
  onSelectParent: (chip: ParentRegionChip) => void;
  onFocusParent: (boundary: ResolvedPlaceBoundary) => void;
  onFitBoundary: (boundary: ResolvedPlaceBoundary) => void;
  onRetry: (boundary: ResolvedPlaceBoundary) => void;
  onClose: () => void;
  analysisMode?: AnalysisMode;
  tempUnit?: TemperatureUnit;
  weather?: WeatherSnapshot | null;
  floodExposure?: FloodExposureAssessment | null;
  heatSummary?: HudHeatSummary | null;
}

function formatDistrictSchemeCaption(kind?: DistrictSchemeKind): string {
  switch (kind) {
    case "congressional":
      return "Congressional / Legislative Districts";
    case "provincial-board":
      return "Provincial Board Districts";
    case "ncr":
      return "NCR Administrative Districts";
    case "submun":
    case "city-admin":
      return "City Administrative Districts";
    case "city-legislative":
      return "City Legislative Districts";
    case "city-council":
      return "City Council Districts";
    default:
      return "Districts";
  }
}

export function SubdivisionSidebar({
  panel,
  activeBoundary,
  showSubdivisionMap,
  onToggleSubdivisionMap,
  subdivisionViewMode,
  onChangeSubdivisionViewMode,
  subdivisionMapLoading = false,
  colorByGroupCode,
  onSelectItem,
  onSelectDistrict,
  onClearDistrict,
  onFocusDistrict,
  onSelectParent,
  onFocusParent,
  onFitBoundary,
  onRetry,
  onClose,
  analysisMode = "off",
  tempUnit = "c",
  weather = null,
  floodExposure = null,
  heatSummary = null,
}: SubdivisionSidebarProps) {
  const {
    parentBoundary,
    status,
    list,
    activeChildCode,
    activeChildName,
    activeChildIsDistrict = false,
    activeChildPopulation = null,
    activeDistrictGroup = null,
    activeDistrictBoundary = null,
    districtBarangaysStatus = "idle",
    districtBarangays = [],
    errorMessage,
  } = panel;

  const [filterText, setFilterText] = useState("");
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const [hoveredRowCode, setHoveredRowCode] = useState<string | null>(null);
  const [districtDetailTab, setDistrictDetailTab] = useState<"barangays" | "lgus">("barangays");
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  // Reset filter and expand when switching to a different parent region/province/city
  useEffect(() => {
    setFilterText("");
    setMobileCollapsed(false);
    setHoveredRowCode(null);
    setDistrictDetailTab("barangays");
  }, [parentBoundary.id]);

  // Reset district filter and default to Barangays whenever a different district is selected
  useEffect(() => {
    setFilterText("");
    setHoveredRowCode(null);
    setDistrictDetailTab("barangays");
  }, [activeDistrictGroup?.id]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const supportsDistricts = Boolean(
    list?.supportsDistricts && list.districtGroups && list.districtGroups.length >= 2
  );
  const effectiveViewMode: SubdivisionViewMode =
    supportsDistricts && subdivisionViewMode === "districts" ? "districts" : "standard";

  const filteredItems = useMemo(() => {
    if (!list) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return list.items;
    return list.items.filter((item) => item.name.toLowerCase().includes(q));
  }, [list, filterText]);

  const filteredDistricts = useMemo(() => {
    if (!list?.districtGroups) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return list.districtGroups;
    return list.districtGroups.filter(
      (group) =>
        group.name.toLowerCase().includes(q) ||
        group.tag.toLowerCase().includes(q) ||
        group.memberItems.some((m) => m.name.toLowerCase().includes(q))
    );
  }, [list, filterText]);

  const isDistrictDrilldown = Boolean(
    effectiveViewMode === "districts" && activeDistrictGroup
  );
  const districtHasLguMembers = Boolean(
    list && (list.parentTier === "province" || list.parentTier === "region")
  );

  const filteredDistrictBarangays = useMemo(() => {
    if (!isDistrictDrilldown) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return districtBarangays;
    return districtBarangays.filter(
      (bgy) =>
        bgy.name.toLowerCase().includes(q) ||
        (bgy.parentMuniName ? bgy.parentMuniName.toLowerCase().includes(q) : false)
    );
  }, [isDistrictDrilldown, districtBarangays, filterText]);

  const filteredDistrictLgus = useMemo(() => {
    if (!isDistrictDrilldown || !activeDistrictGroup) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return activeDistrictGroup.memberItems;
    return activeDistrictGroup.memberItems.filter((m) =>
      m.name.toLowerCase().includes(q)
    );
  }, [isDistrictDrilldown, activeDistrictGroup, filterText]);

  const handleCopyLink = async () => {
    const ok = await copyCurrentUrlToClipboard();
    if (!ok) return;
    setCopied(true);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copiedTimerRef.current = null;
    }, 1800);
  };

  const backChip =
    list && list.parentParents.length > 0
      ? list.parentParents[0]
      : parentBoundary.parents.length > 0
      ? parentBoundary.parents[0]
      : null;

  const parentTitle = list?.parentName ?? parentBoundary.name;
  const parentTier = list?.parentTier ?? parentBoundary.tier;
  const childLabel =
    effectiveViewMode === "districts"
      ? "Districts"
      : list?.childLabel ??
        (parentTier === "province"
          ? "Cities & Municipalities"
          : parentTier === "region"
          ? "Provinces"
          : "Barangays");

  const standardTabLabel =
    list?.parentTier === "city" || list?.parentTier === "municipality"
      ? "Barangays"
      : "Cities & Towns";

  const visibleCount =
    effectiveViewMode === "districts"
      ? list?.districtGroups?.length ?? 0
      : list?.items.length ?? 0;

  const handleItemClick = (item: SubdivisionItem) => {
    if (!list) return;
    if (item.tier === "barangay" && typeof window !== "undefined" && window.innerWidth < 640) {
      setMobileCollapsed(true);
    }
    onSelectItem(item, list);
  };

  const handleDistrictClick = (group: DistrictSubdivisionGroup) => {
    if (!list) return;
    onSelectDistrict(group, list);
  };

  return (
    <aside
      aria-label={`${parentTitle} ${childLabel}`}
      className="pointer-events-auto flex max-h-[48dvh] w-full flex-col sm:max-h-full sm:w-[320px]"
    >
      <div className="atlas-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-[3px]">
        {/* Header */}
        <div className="shrink-0 border-b border-[#ede7db]/10 px-3 py-2.5">
          {/* Top bar: back breadcrumb + controls */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {backChip ? (
                <button
                  type="button"
                  onClick={() => onSelectParent(backChip)}
                  title={`Back to ${backChip.name} (${formatPlaceTierLabel(backChip.tier)})`}
                  className="flex min-w-0 items-center gap-1 rounded-[4px] border border-[#ede7db]/12 bg-[#ede7db]/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#cfc8ba] transition-colors hover:border-[#f26b55]/60 hover:text-[#f3ede1]"
                >
                  <ArrowLeft className="h-3 w-3 shrink-0 text-[#f26b55]" />
                  <span className="truncate">{backChip.name}</span>
                </button>
              ) : (
                <span className="text-[11px] font-medium text-[#7c776d]">
                  Philippines
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onFitBoundary(activeBoundary ?? parentBoundary)}
                title={`Zoom to ${activeChildName ?? parentTitle}`}
                aria-label={`Zoom to ${activeChildName ?? parentTitle}`}
                className="flex h-6 w-6 items-center justify-center rounded-[2px] text-[#9c968b] transition-colors hover:bg-[#ede7db]/10 hover:text-[#ede7db]"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                title="Copy shareable link"
                aria-label="Copy shareable link"
                className={`flex h-6 items-center gap-1 rounded-[2px] px-1.5 font-mono text-[9.5px] transition-colors ${
                  copied
                    ? "bg-[#d4955a]/20 text-[#f3ede1]"
                    : "text-[#9c968b] hover:bg-[#ede7db]/10 hover:text-[#ede7db]"
                }`}
              >
                {copied ? (
                  <Check className="h-3 w-3 text-[#d4955a]" />
                ) : (
                  <Link2 className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setMobileCollapsed((prev) => !prev)}
                aria-label={mobileCollapsed ? "Expand list" : "Collapse list"}
                className="flex h-6 w-6 items-center justify-center rounded-[2px] text-[#9c968b] transition-colors hover:text-[#ede7db] sm:hidden"
              >
                {mobileCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                title="Close sidebar"
                aria-label="Close places sidebar"
                className="flex h-6 w-6 items-center justify-center rounded-[2px] text-[#8c877c] transition-colors hover:bg-[#ede7db]/10 hover:text-[#ede7db]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Parent name + explicit place type label + subdivision count */}
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => onFocusParent(parentBoundary)}
              className="block w-full truncate text-left text-[15px] leading-snug font-medium text-[#f3ede1] transition-colors hover:text-[#f26b55]"
              title={`Highlight entire ${parentTitle} (${formatPlaceTierLabel(parentTier)})`}
            >
              {parentTitle}
            </button>
            <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[11.5px]">
              <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#d4955a]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#f26b55]" aria-hidden="true" />
                <span>{formatPlaceTierLabel(parentTier)}</span>
                {status === "ready" && typeof list?.parentPopulation === "number" && (
                  <span className="truncate font-normal tabular-nums text-[#b4aea2]">
                    · Pop. {formatPopulation(list.parentPopulation)}
                  </span>
                )}
              </span>
              {status === "ready" && list && (
                <span className="shrink-0 tabular-nums text-[#9c968b]">
                  {visibleCount} {childLabel}
                </span>
              )}
            </div>
          </div>

          {/* Colored Subdivision Map toggle + Districts view switcher */}
          {status === "ready" && list && (
            <div className="mt-2.5 space-y-2 border-t border-[#ede7db]/10 pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#b4aea2]">
                  <Layers className="h-3 w-3 shrink-0 text-[#d4955a]" />
                  <span>Color map</span>
                  {showSubdivisionMap && subdivisionMapLoading && (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#d4955a]" />
                  )}
                </span>

                <button
                  type="button"
                  role="switch"
                  aria-checked={showSubdivisionMap}
                  aria-label="Toggle colored subdivision map"
                  onClick={onToggleSubdivisionMap}
                  className={`flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    showSubdivisionMap
                      ? "border-[#d4955a]/60 bg-[#d4955a]/16 text-[#f3ede1] hover:bg-[#d4955a]/24"
                      : "border-[#ede7db]/14 bg-[#0c0c0b]/70 text-[#8c877c] hover:text-[#ede7db]"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full transition-colors ${
                      showSubdivisionMap ? "bg-[#cfe3b6]" : "bg-[#656159]"
                    }`}
                    aria-hidden="true"
                  />
                  <span>{showSubdivisionMap ? "On" : "Off"}</span>
                </button>
              </div>

              {supportsDistricts && (
                <div className="space-y-1">
                  <div
                    role="tablist"
                    aria-label="Subdivision view mode"
                    className="grid grid-cols-2 gap-0.5 rounded-[5px] border border-[#ede7db]/12 bg-[#0c0c0b]/75 p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={effectiveViewMode === "standard"}
                      onClick={() => onChangeSubdivisionViewMode("standard")}
                      className={`min-h-[28px] rounded-[4px] px-2 py-1 text-[11.5px] font-medium transition-colors ${
                        effectiveViewMode === "standard"
                          ? "bg-[#ede7db] text-[#111110]"
                          : "text-[#9c968b] hover:text-[#ede7db]"
                      }`}
                    >
                      {standardTabLabel}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={effectiveViewMode === "districts"}
                      onClick={() => onChangeSubdivisionViewMode("districts")}
                      className={`min-h-[28px] rounded-[4px] px-2 py-1 text-[11.5px] font-medium transition-colors ${
                        effectiveViewMode === "districts"
                          ? "bg-[#ede7db] text-[#111110]"
                          : "text-[#9c968b] hover:text-[#ede7db]"
                      }`}
                    >
                      Districts
                    </button>
                  </div>
                  {effectiveViewMode === "districts" && (
                    <div className="text-[10px] text-[#8c877c]">
                      {formatDistrictSchemeCaption(list.districtSchemeKind)}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Active child indicator with explicit place type & population */}
          {activeChildName && (!isDistrictDrilldown || !activeChildIsDistrict) && (
            <div className="mt-2 space-y-1 rounded-[4px] border border-[#f26b55]/30 bg-[#f26b55]/10 px-2.5 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-baseline gap-1.5 text-[12px] text-[#f3ede1]">
                  <span className="h-1.5 w-1.5 shrink-0 self-center rounded-full bg-[#f26b55]" />
                  <span className="truncate font-medium">{activeChildName}</span>
                  <span className="shrink-0 text-[10.5px] font-medium text-[#d4955a]">
                    {activeChildIsDistrict
                      ? "District"
                      : formatPlaceTierLabel(activeBoundary?.tier ?? "barangay")}
                  </span>
                </span>
                <div className="flex shrink-0 items-center gap-2 text-[11px] font-medium">
                  {activeBoundary && (
                    <button
                      type="button"
                      onClick={() => onFitBoundary(activeBoundary)}
                      className="text-[#cfc8ba] hover:text-[#f3ede1] hover:underline"
                    >
                      Zoom
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      isDistrictDrilldown ? onFocusDistrict() : onFocusParent(parentBoundary)
                    }
                    className="text-[#d4955a] hover:underline"
                  >
                    {isDistrictDrilldown ? "District" : "Show all"}
                  </button>
                </div>
              </div>
              {typeof activeChildPopulation === "number" && (
                <div className="flex items-baseline justify-between gap-2 pl-3 text-[11px] tabular-nums">
                  <span className="font-medium text-[#f3ede1]">
                    Pop. {formatPopulation(activeChildPopulation)}
                  </span>
                  <span className="text-[10px] text-[#9c968b]">2024 PSA Census</span>
                </div>
              )}
            </div>
          )}

          {/* Compact live environmental readout for active region/subdivision */}
          {analysisMode === "flood" && floodExposure && (
            <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-[#ede7db]/8 pt-2 text-[11px] tabular-nums">
              <span className="truncate text-[#9c968b]">
                {weather
                  ? `Rain ${weather.precipitationMmHr.toFixed(1)} mm/h · 24h ${weather.rainfallPast24hMm.toFixed(0)} mm`
                  : "Flood exposure"}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-medium text-[#f3ede1]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: floodExposure.overallColor }}
                  aria-hidden="true"
                />
                <span>{floodExposure.overallTier}</span>
              </span>
            </div>
          )}

          {analysisMode === "heat" && heatSummary && (
            <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-[#ede7db]/8 pt-2 text-[11px] tabular-nums">
              <span className="truncate text-[#9c968b]">
                HI {formatTemperature(heatSummary.heatIndexC, tempUnit, 0)} · Air{" "}
                {formatTemperature(heatSummary.adjustedTempC, tempUnit, 0)}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-medium text-[#f3ede1]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: heatSummary.category.color }}
                  aria-hidden="true"
                />
                <span>{heatSummary.category.label}</span>
              </span>
            </div>
          )}
        </div>

        {/* Collapsible body (always open on sm+ desktop) */}
        <div
          className={`flex min-h-0 flex-1 flex-col ${mobileCollapsed ? "hidden sm:flex" : "flex"}`}
        >
          {/* District drill-down header showing all encompassing barangays */}
          {status === "ready" && list && isDistrictDrilldown && activeDistrictGroup && (
            <div className="shrink-0 space-y-1.5 border-b border-[#ede7db]/10 bg-[#151513]/85 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onClearDistrict}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-[#ede7db]/14 bg-[#ede7db]/[0.05] px-2 py-0.5 text-[11px] font-medium text-[#cfc8ba] transition-colors hover:border-[#f26b55]/60 hover:text-[#f3ede1]"
                >
                  <ArrowLeft className="h-3 w-3 text-[#f26b55]" />
                  <span>All Districts</span>
                </button>
                {activeDistrictBoundary && (
                  <button
                    type="button"
                    onClick={() => onFitBoundary(activeDistrictBoundary)}
                    className="text-[11px] font-medium text-[#d4955a] hover:underline"
                  >
                    Fit district
                  </button>
                )}
              </div>

              <div>
                <div className="truncate text-[13px] font-semibold text-[#f3ede1]">
                  {activeDistrictGroup.name}
                </div>
                <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[11px] tabular-nums">
                  <span className="text-[#b4aea2]">
                    {typeof activeDistrictGroup.population === "number"
                      ? `Pop. ${formatPopulation(activeDistrictGroup.population)}`
                      : activeDistrictGroup.tag}
                  </span>
                  <span className="text-[#9c968b]">
                    {districtBarangaysStatus === "loading"
                      ? "Loading barangays…"
                      : `${districtBarangays.length} ${
                          districtBarangays.length === 1 ? "Barangay" : "Barangays"
                        }`}
                  </span>
                </div>
              </div>

              {districtHasLguMembers && (
                <div
                  role="tablist"
                  aria-label="District contents"
                  className="grid grid-cols-2 gap-0.5 rounded-[4px] border border-[#ede7db]/12 bg-[#0c0c0b]/75 p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={districtDetailTab === "barangays"}
                    onClick={() => setDistrictDetailTab("barangays")}
                    className={`rounded-[3px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      districtDetailTab === "barangays"
                        ? "bg-[#d4955a]/22 text-[#f3ede1]"
                        : "text-[#8c877c] hover:text-[#ede7db]"
                    }`}
                  >
                    Barangays ({districtBarangays.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={districtDetailTab === "lgus"}
                    onClick={() => setDistrictDetailTab("lgus")}
                    className={`rounded-[3px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      districtDetailTab === "lgus"
                        ? "bg-[#d4955a]/22 text-[#f3ede1]"
                        : "text-[#8c877c] hover:text-[#ede7db]"
                    }`}
                  >
                    Cities & Towns ({activeDistrictGroup.memberItems.length})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Filter box when list has more than 6 entries (or in Districts / District barangay drill-down) */}
          {status === "ready" &&
            list &&
            ((effectiveViewMode === "standard" && list.items.length > 6) ||
              (effectiveViewMode === "districts" &&
                !isDistrictDrilldown &&
                (list.districtGroups?.length ?? 0) > 3) ||
              (isDistrictDrilldown &&
                ((districtDetailTab === "barangays" && districtBarangays.length > 6) ||
                  (districtDetailTab === "lgus" &&
                    (activeDistrictGroup?.memberItems.length ?? 0) > 6)))) && (
              <div className="shrink-0 border-b border-[#ede7db]/10 bg-[#0d0d0c]/60 px-2.5 py-1.5">
                <div className="flex items-center gap-2 rounded-[2px] border border-[#ede7db]/14 bg-[#111110]/90 px-2 py-1 focus-within:border-[#d4955a]/60">
                  <Search className="h-3 w-3 shrink-0 text-[#7c776d]" />
                  <input
                    type="text"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder={
                      isDistrictDrilldown
                        ? districtDetailTab === "lgus"
                          ? "Filter cities & towns…"
                          : districtHasLguMembers
                          ? `Filter ${districtBarangays.length} barangays or towns…`
                          : `Filter ${districtBarangays.length} barangays…`
                        : effectiveViewMode === "districts"
                        ? "Filter districts or places…"
                        : `Filter ${list.items.length} ${childLabel.toLowerCase()}…`
                    }
                    aria-label={`Filter ${childLabel}`}
                    className="w-full bg-transparent text-[12px] text-[#ede7db] placeholder:text-[#706b62] focus:outline-none"
                  />
                  {filterText && (
                    <button
                      type="button"
                      onClick={() => setFilterText("")}
                      aria-label="Clear filter"
                      className="text-[#8c877c] hover:text-[#ede7db]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

          {/* List body */}
          {status === "loading" && (
            <div className="flex items-center gap-2 px-3 py-4 font-mono text-[11px] text-[#9c968b]">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#d4955a]" />
              <span>Loading {childLabel.toLowerCase()}…</span>
            </div>
          )}

          {status === "error" && (
            <div className="space-y-2 px-3 py-3">
              <p className="text-[11.5px] text-[#e08a7a]">
                {errorMessage ?? `Could not load ${childLabel.toLowerCase()}.`}
              </p>
              <button
                type="button"
                onClick={() => onRetry(parentBoundary)}
                className="flex w-full items-center justify-center gap-1.5 rounded-[2px] border border-[#ede7db]/18 bg-[#ede7db]/[0.06] px-2.5 py-1.5 text-[11.5px] text-[#ede7db] hover:bg-[#ede7db]/14"
              >
                <RotateCw className="h-3 w-3 text-[#d4955a]" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {status === "ready" && list && isDistrictDrilldown && activeDistrictGroup && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {districtHasLguMembers && districtDetailTab === "lgus" ? (
                filteredDistrictLgus.length === 0 ? (
                  <div className="px-3 py-4 font-mono text-[11px] text-[#7c776d]">
                    No matches for &ldquo;{filterText.trim()}&rdquo;
                  </div>
                ) : (
                  <ul className="divide-y divide-[#ede7db]/[0.06]">
                    {filteredDistrictLgus.map((item) => {
                      const isHovered = hoveredRowCode === item.code;
                      const showPop = isHovered && typeof item.population === "number";
                      return (
                        <li key={item.code}>
                          <button
                            type="button"
                            onClick={() => handleItemClick(item)}
                            onMouseEnter={() => setHoveredRowCode(item.code)}
                            onMouseLeave={() =>
                              setHoveredRowCode((prev) => (prev === item.code ? null : prev))
                            }
                            onFocus={() => setHoveredRowCode(item.code)}
                            onBlur={() =>
                              setHoveredRowCode((prev) => (prev === item.code ? null : prev))
                            }
                            className="flex min-h-[38px] w-full items-center justify-between gap-2 border-l-2 border-transparent px-3 py-2 text-left text-[#d8d2c6] transition-colors hover:bg-[#ede7db]/[0.06] hover:text-[#f3ede1] sm:min-h-0 sm:py-1.5"
                          >
                            <span className="truncate text-[12.5px] font-medium">
                              {item.name}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                              {showPop ? (
                                <span className="text-[11px] font-medium text-[#d4955a]">
                                  Pop. {formatPopulation(item.population)}
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium text-[#7c776d]">
                                  {formatPlaceTierLabel(item.tier)}
                                </span>
                              )}
                              <ChevronRight className="h-3 w-3 text-[#7c776d]" />
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : districtBarangaysStatus === "loading" ? (
                <div className="flex items-center gap-2 px-3 py-4 font-mono text-[11px] text-[#9c968b]">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#d4955a]" />
                  <span>
                    Loading barangays in {activeDistrictGroup.name}…
                  </span>
                </div>
              ) : filteredDistrictBarangays.length === 0 ? (
                <div className="px-3 py-4 font-mono text-[11px] text-[#7c776d]">
                  {filterText.trim()
                    ? `No matches for "${filterText.trim()}"`
                    : "No barangays found for this district."}
                </div>
              ) : (
                <ul className="divide-y divide-[#ede7db]/[0.06]">
                  {filteredDistrictBarangays.map((bgy) => {
                    const isActive = !activeChildIsDistrict && bgy.code === activeChildCode;
                    const isHovered = hoveredRowCode === bgy.code;
                    const showPop =
                      (isHovered || isActive) && typeof bgy.population === "number";
                    const swatch = showSubdivisionMap ? colorByGroupCode[bgy.code] : undefined;
                    return (
                      <li key={bgy.code}>
                        <button
                          type="button"
                          onClick={() => handleItemClick(bgy)}
                          onMouseEnter={() => setHoveredRowCode(bgy.code)}
                          onMouseLeave={() =>
                            setHoveredRowCode((prev) => (prev === bgy.code ? null : prev))
                          }
                          onFocus={() => setHoveredRowCode(bgy.code)}
                          onBlur={() =>
                            setHoveredRowCode((prev) => (prev === bgy.code ? null : prev))
                          }
                          className={`flex min-h-[38px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors sm:min-h-0 sm:py-1.5 ${
                            isActive
                              ? "border-l-2 border-[#f26b55] bg-[#f26b55]/14 text-[#f7f2e8]"
                              : "border-l-2 border-transparent text-[#d8d2c6] hover:bg-[#ede7db]/[0.06] hover:text-[#f3ede1] active:bg-[#ede7db]/12"
                          }`}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            {swatch && (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-[2px] border border-black/35"
                                style={{ backgroundColor: swatch }}
                                aria-hidden="true"
                              />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12.5px] font-medium">
                                {bgy.name}
                              </span>
                              {bgy.parentMuniName && (
                                <span className="block truncate text-[10px] text-[#8c877c]">
                                  {bgy.parentMuniName}
                                </span>
                              )}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                            {showPop ? (
                              <span className="text-[11px] font-medium text-[#d4955a]">
                                Pop. {formatPopulation(bgy.population)}
                              </span>
                            ) : (
                              <span
                                className={`text-[11px] font-medium ${
                                  isActive ? "text-[#f26b55]" : "text-[#7c776d]"
                                }`}
                              >
                                Barangay
                              </span>
                            )}
                            {isActive && (
                              <span className="h-1.5 w-1.5 rounded-full bg-[#f26b55]" />
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {status === "ready" && list && effectiveViewMode === "districts" && !isDistrictDrilldown && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {filteredDistricts.length === 0 ? (
                <div className="px-3 py-4 font-mono text-[11px] text-[#7c776d]">
                  No matches for &ldquo;{filterText.trim()}&rdquo;
                </div>
              ) : (
                <ul className="divide-y divide-[#ede7db]/[0.06]">
                  {filteredDistricts.map((group) => {
                    const isActive = activeChildIsDistrict && group.id === activeChildCode;
                    const isHovered = hoveredRowCode === group.id;
                    const showPop =
                      (isHovered || isActive) && typeof group.population === "number";
                    const swatch = showSubdivisionMap ? colorByGroupCode[group.id] : undefined;
                    const memberCount = group.memberItems.length;
                    const previewNames = group.memberItems.map((m) => m.name).join(", ");

                    return (
                      <li key={group.id}>
                        <button
                          type="button"
                          onClick={() => handleDistrictClick(group)}
                          onMouseEnter={() => setHoveredRowCode(group.id)}
                          onMouseLeave={() =>
                            setHoveredRowCode((prev) => (prev === group.id ? null : prev))
                          }
                          onFocus={() => setHoveredRowCode(group.id)}
                          onBlur={() =>
                            setHoveredRowCode((prev) => (prev === group.id ? null : prev))
                          }
                          className={`flex w-full flex-col gap-1 px-3 py-2 text-left transition-colors ${
                            isActive
                              ? "border-l-2 border-[#f26b55] bg-[#f26b55]/14 text-[#f7f2e8]"
                              : "border-l-2 border-transparent text-[#d8d2c6] hover:bg-[#ede7db]/[0.06] hover:text-[#f3ede1]"
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2">
                              {swatch && (
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-[2px] border border-black/35"
                                  style={{ backgroundColor: swatch }}
                                  aria-hidden="true"
                                />
                              )}
                              <span className="truncate text-[12.5px] font-medium">
                                {group.name}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 text-[10.5px] font-medium tabular-nums text-[#8c877c]">
                              {showPop ? (
                                <span className="text-[#d4955a]">
                                  Pop. {formatPopulation(group.population)}
                                </span>
                              ) : group.independentCity ? (
                                <span className="text-[#d4955a]">{group.tag}</span>
                              ) : memberCount > 0 ? (
                                <span>
                                  {memberCount}{" "}
                                  {list.districtSchemeKind === "submun" ||
                                  list.districtSchemeKind === "city-admin" ||
                                  list.districtSchemeKind === "city-legislative" ||
                                  list.districtSchemeKind === "city-council"
                                    ? memberCount === 1
                                      ? "Brgy"
                                      : "Brgys"
                                    : memberCount === 1
                                    ? "LGU"
                                    : "LGUs"}
                                </span>
                              ) : (
                                <span>{group.tag}</span>
                              )}
                            </span>
                          </div>

                          {previewNames && !isActive && (
                            <span className="line-clamp-2 pl-[18px] text-[10.5px] leading-snug text-[#8c877c]">
                              {previewNames}
                            </span>
                          )}
                        </button>

                        {/* Expanded constituent places when this district is active */}
                        {isActive && group.memberItems.length > 0 && (
                          <div className="border-l-2 border-[#f26b55]/50 bg-[#0d0d0c]/55 px-3 py-2">
                            <div className="flex flex-wrap gap-1">
                              {group.memberItems.slice(0, 40).map((member) => (
                                <button
                                  key={member.code}
                                  type="button"
                                  onClick={() => handleItemClick(member)}
                                  title={`Open ${member.name} (${formatPlaceTierLabel(member.tier)})`}
                                  className="inline-flex items-center gap-1 rounded-[3px] border border-[#ede7db]/14 bg-[#ede7db]/[0.05] px-2 py-0.5 text-[11px] text-[#e6dfd2] transition-colors hover:border-[#f26b55]/60 hover:bg-[#f26b55]/14 hover:text-[#f7f2e8]"
                                >
                                  <span>{member.name}</span>
                                  {member.tier !== "barangay" && (
                                    <ChevronRight className="h-2.5 w-2.5 text-[#8c877c]" />
                                  )}
                                </button>
                              ))}
                              {group.memberItems.length > 40 && (
                                <span className="px-1 py-0.5 text-[10.5px] text-[#7c776d]">
                                  +{group.memberItems.length - 40} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {status === "ready" && list && effectiveViewMode === "standard" && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {filteredItems.length === 0 ? (
                <div className="px-3 py-4 font-mono text-[11px] text-[#7c776d]">
                  No matches for &ldquo;{filterText.trim()}&rdquo;
                </div>
              ) : (
                <ul className="divide-y divide-[#ede7db]/[0.06]">
                  {filteredItems.map((item) => {
                    const isActive = !activeChildIsDistrict && item.code === activeChildCode;
                    const isHovered = hoveredRowCode === item.code;
                    const showPop =
                      (isHovered || isActive) && typeof item.population === "number";
                    const isDrillable = item.tier !== "barangay";
                    const swatch = showSubdivisionMap ? colorByGroupCode[item.code] : undefined;
                    return (
                      <li key={item.code}>
                        <button
                          type="button"
                          onClick={() => handleItemClick(item)}
                          onMouseEnter={() => setHoveredRowCode(item.code)}
                          onMouseLeave={() =>
                            setHoveredRowCode((prev) => (prev === item.code ? null : prev))
                          }
                          onFocus={() => setHoveredRowCode(item.code)}
                          onBlur={() =>
                            setHoveredRowCode((prev) => (prev === item.code ? null : prev))
                          }
                          className={`flex min-h-[38px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors sm:min-h-0 sm:py-1.5 ${
                            isActive
                              ? "border-l-2 border-[#f26b55] bg-[#f26b55]/14 text-[#f7f2e8]"
                              : "border-l-2 border-transparent text-[#d8d2c6] hover:bg-[#ede7db]/[0.06] hover:text-[#f3ede1] active:bg-[#ede7db]/12"
                          }`}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            {swatch && (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-[2px] border border-black/35"
                                style={{ backgroundColor: swatch }}
                                aria-hidden="true"
                              />
                            )}
                            <span className="truncate text-[12.5px] font-medium">
                              {item.name}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                            {showPop ? (
                              <span className="text-[11px] font-medium text-[#d4955a]">
                                Pop. {formatPopulation(item.population)}
                              </span>
                            ) : (
                              <span
                                className={`text-[11px] font-medium ${
                                  isActive ? "text-[#f26b55]" : "text-[#7c776d]"
                                }`}
                              >
                                {formatPlaceTierLabel(item.tier)}
                              </span>
                            )}
                            {isDrillable ? (
                              <ChevronRight className="h-3 w-3 text-[#7c776d]" />
                            ) : isActive ? (
                              <span className="h-1.5 w-1.5 rounded-full bg-[#f26b55]" />
                            ) : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

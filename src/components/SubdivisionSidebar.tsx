"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Droplets,
  Flame,
  Footprints,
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
import type { WalkabilityAssessment } from "@/lib/walkability";
import type { WeatherSnapshot } from "@/lib/weather-client";
import type { HudHeatSummary } from "./ElevationHud";
import type {
  SubdivisionItem,
  SubdivisionListResult,
} from "@/lib/psgc-boundaries";
import { copyCurrentUrlToClipboard } from "@/lib/url-state";

export interface SubdivisionPanelState {
  parentBoundary: ResolvedPlaceBoundary;
  status: "loading" | "ready" | "error";
  list: SubdivisionListResult | null;
  activeChildCode: string | null;
  activeChildName: string | null;
  errorMessage?: string;
}

interface SubdivisionSidebarProps {
  panel: SubdivisionPanelState;
  activeBoundary: ResolvedPlaceBoundary | null;
  onSelectItem: (item: SubdivisionItem, list: SubdivisionListResult) => void;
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
  walkability?: WalkabilityAssessment | null;
}

export function SubdivisionSidebar({
  panel,
  activeBoundary,
  onSelectItem,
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
  walkability = null,
}: SubdivisionSidebarProps) {
  const { parentBoundary, status, list, activeChildCode, activeChildName, errorMessage } =
    panel;

  const [filterText, setFilterText] = useState("");
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  // Reset filter and expand when switching to a different parent region/province/city
  useEffect(() => {
    setFilterText("");
    setMobileCollapsed(false);
  }, [parentBoundary.id]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const filteredItems = useMemo(() => {
    if (!list) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return list.items;
    return list.items.filter((item) => item.name.toLowerCase().includes(q));
  }, [list, filterText]);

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
    list?.childLabel ??
    (parentTier === "province"
      ? "Cities & Municipalities"
      : parentTier === "region"
      ? "Provinces"
      : "Barangays");

  const handleItemClick = (item: SubdivisionItem) => {
    if (!list) return;
    // On narrow mobile screens, collapse the list after picking a barangay so the bordered region is visible
    if (item.tier === "barangay" && typeof window !== "undefined" && window.innerWidth < 640) {
      setMobileCollapsed(true);
    }
    onSelectItem(item, list);
  };

  return (
    <aside
      aria-label={`${parentTitle} ${childLabel}`}
      className="pointer-events-auto flex max-h-[44dvh] w-full flex-col sm:max-h-full sm:w-[320px]"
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
              <span className="flex items-center gap-1.5 font-medium text-[#d4955a]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#f26b55]" aria-hidden="true" />
                {formatPlaceTierLabel(parentTier)}
              </span>
              {status === "ready" && list && (
                <span className="shrink-0 tabular-nums text-[#9c968b]">
                  {list.items.length} {childLabel}
                </span>
              )}
            </div>
          </div>

          {/* Active child indicator with explicit place type (e.g. Barangay / City / Municipality) */}
          {activeChildName && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-[4px] border border-[#f26b55]/30 bg-[#f26b55]/10 px-2.5 py-1.5">
              <span className="flex min-w-0 items-baseline gap-1.5 text-[12px] text-[#f3ede1]">
                <span className="h-1.5 w-1.5 shrink-0 self-center rounded-full bg-[#f26b55]" />
                <span className="truncate font-medium">{activeChildName}</span>
                <span className="shrink-0 text-[10.5px] font-medium text-[#d4955a]">
                  {formatPlaceTierLabel(activeBoundary?.tier ?? "barangay")}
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
                  onClick={() => onFocusParent(parentBoundary)}
                  className="text-[#d4955a] hover:underline"
                >
                  Show all
                </button>
              </div>
            </div>
          )}
          {/* Compact live environmental readout for active region/subdivision */}
          {analysisMode === "flood" && floodExposure && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-[4px] border border-[#ede7db]/10 bg-[#0c0c0b]/70 px-2.5 py-1.5 text-[10.5px] tabular-nums">
              <span className="flex min-w-0 items-center gap-1.5 text-[#cfc8ba]">
                <Droplets className="h-3 w-3 shrink-0 text-[#6ad4ea]" />
                <span className="truncate">
                  {weather
                    ? `Rain ${weather.precipitationMmHr.toFixed(1)}mm/h · 24h ${weather.rainfallPast24hMm.toFixed(0)}mm`
                    : "Terrain flood exposure"}
                </span>
              </span>
              <span
                className="shrink-0 rounded-[3px] px-1.5 py-0.5 text-[9.5px] font-semibold"
                style={{
                  backgroundColor: `${floodExposure.overallColor}26`,
                  color: floodExposure.overallColor,
                }}
              >
                {floodExposure.overallTier}
              </span>
            </div>
          )}

          {analysisMode === "heat" && heatSummary && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-[4px] border border-[#ede7db]/10 bg-[#0c0c0b]/70 px-2.5 py-1.5 text-[10.5px] tabular-nums">
              <span className="flex min-w-0 items-center gap-1.5 text-[#cfc8ba]">
                <Flame className="h-3 w-3 shrink-0 text-[#e5823c]" />
                <span className="truncate">
                  HI {formatTemperature(heatSummary.heatIndexC, tempUnit, 0)} · Air{" "}
                  {formatTemperature(heatSummary.adjustedTempC, tempUnit, 0)}
                </span>
              </span>
              <span
                className="shrink-0 rounded-[3px] px-1.5 py-0.5 text-[9.5px] font-semibold"
                style={{
                  backgroundColor: `${heatSummary.category.color}26`,
                  color: heatSummary.category.color,
                }}
              >
                {heatSummary.category.label}
              </span>
            </div>
          )}

          {analysisMode === "walk" && walkability && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-[4px] border border-[#ede7db]/10 bg-[#0c0c0b]/70 px-2.5 py-1.5 text-[10.5px] tabular-nums">
              <span className="flex min-w-0 items-center gap-1.5 text-[#cfc8ba]">
                <Footprints className="h-3 w-3 shrink-0 text-[#58b688]" />
                <span className="truncate">
                  Walk {walkability.overallScore}/100 · {walkability.slopePercent.toFixed(1)}% grade
                </span>
              </span>
              <span
                className="shrink-0 rounded-[3px] px-1.5 py-0.5 text-[9.5px] font-semibold"
                style={{
                  backgroundColor: `${walkability.ratingColor}26`,
                  color: walkability.ratingColor,
                }}
              >
                {walkability.ratingLabel}
              </span>
            </div>
          )}
        </div>

        {/* Collapsible body (always open on sm+ desktop) */}
        <div
          className={`flex min-h-0 flex-1 flex-col ${mobileCollapsed ? "hidden sm:flex" : "flex"}`}
        >
          {/* Filter box when list has more than 6 entries */}
          {status === "ready" && list && list.items.length > 6 && (
            <div className="shrink-0 border-b border-[#ede7db]/10 bg-[#0d0d0c]/60 px-2.5 py-1.5">
              <div className="flex items-center gap-2 rounded-[2px] border border-[#ede7db]/14 bg-[#111110]/90 px-2 py-1 focus-within:border-[#d4955a]/60">
                <Search className="h-3 w-3 shrink-0 text-[#7c776d]" />
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder={`Filter ${list.items.length} ${childLabel.toLowerCase()}…`}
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

          {status === "ready" && list && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {filteredItems.length === 0 ? (
                <div className="px-3 py-4 font-mono text-[11px] text-[#7c776d]">
                  No matches for &ldquo;{filterText.trim()}&rdquo;
                </div>
              ) : (
                <ul className="divide-y divide-[#ede7db]/[0.06]">
                  {filteredItems.map((item) => {
                    const isActive = item.code === activeChildCode;
                    const isDrillable = item.tier !== "barangay";
                    return (
                      <li key={item.code}>
                        <button
                          type="button"
                          onClick={() => handleItemClick(item)}
                          className={`flex min-h-[38px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors sm:min-h-0 sm:py-1.5 ${
                            isActive
                              ? "border-l-2 border-[#f26b55] bg-[#f26b55]/14 text-[#f7f2e8]"
                              : "border-l-2 border-transparent text-[#d8d2c6] hover:bg-[#ede7db]/[0.06] hover:text-[#f3ede1] active:bg-[#ede7db]/12"
                          }`}
                        >
                          <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                            {item.name}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span
                              className={`text-[11px] font-medium ${
                                isActive ? "text-[#f26b55]" : "text-[#7c776d]"
                              }`}
                            >
                              {formatPlaceTierLabel(item.tier)}
                            </span>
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

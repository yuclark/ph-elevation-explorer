"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Compass, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { ExploreBrowser } from "./ExploreBrowser";
import type { NominatimResult } from "@/lib/geocoder";
import {
  formatElevation,
  PH_TERRAIN_PRESETS,
  type ElevationUnit,
  type TerrainPreset,
} from "@/lib/ph-presets";

interface SearchBarProps {
  onSelectLocation: (result: NominatimResult) => void;
  onSelectPreset?: (preset: TerrainPreset) => void;
  onExploreOpen?: () => void;
  onResetOverview?: () => void;
  unit?: ElevationUnit;
  showLabel?: boolean;
  activeLabel?: string | null;
  mobileControlsOpen?: boolean;
  onToggleMobileControls?: () => void;
}

export const SearchBar = memo(function SearchBar({
  onSelectLocation,
  onSelectPreset,
  onResetOverview,
  onExploreOpen,
  unit = "m",
  showLabel = true,
  activeLabel,
  mobileControlsOpen = false,
  onToggleMobileControls,
}: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [exploring, setExploring] = useState(false);
  const [selected, setSelected] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const exploreRef = useRef<HTMLButtonElement>(null);
  const displayQuery = selected && !activeLabel ? "" : query;
  const browsing = isOpen && exploring;
  const presets = selected || query.trim().length < 2;
  const open = isOpen && !exploring && (!presets || Boolean(onSelectPreset));
  const count = presets ? PH_TERRAIN_PRESETS.length + Number(Boolean(onResetOverview)) : results.length;

  const openSearch = () => {
    onExploreOpen?.();
    if (mobileControlsOpen) onToggleMobileControls?.();
    setExploring(false);
    setIsOpen(true);
    setHighlightedIndex(-1);
  };

  useEffect(() => {
    const handleGlobalKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (selected || trimmed.length < 2) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = window.setTimeout(async () => {
      try {
        const { searchPhilippinesLocations } = await import("@/lib/geocoder");
        if (signal.aborted) return;
        const items = await searchPhilippinesLocations(trimmed, signal);
        if (!signal.aborted) setResults(items);
      } catch (err) {
        if (!signal.aborted) {
          setError(err instanceof Error && err.name === "NominatimError"
            ? err.message
            : "Geocoder unavailable. Try again.");
        }
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    }, 320);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query, selected]);

  const active = highlightedIndex < 0 && !presets && count ? 0 : highlightedIndex;

  // Mobile keyboards can shrink the visual viewport without changing dvh.
  useEffect(() => {
    const viewport = window.visualViewport;
    const popup = popupRef.current;
    if (!open || !viewport || !popup) return;
    const resize = () => {
      const space = viewport.offsetTop + viewport.height - popup.getBoundingClientRect().top;
      popup.style.setProperty("--available", `${Math.max(48, space - 12)}px`);
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    list?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const updateQuery = (value: string, mode: "search" | "selection" | "tour" = "search") => {
    setQuery(value);
    setSelected(mode !== "search");
    setResults([]);
    setError(null);
    setIsLoading(mode === "search" && value.trim().length >= 2);
    setHighlightedIndex(-1);
    setExploring(mode === "tour");
    setIsOpen(mode !== "selection");
  };

  const closeBrowser = () => {
    setIsOpen(false);
    exploreRef.current?.focus();
  };

  const choose = (index: number) => {
    if (index < 0 || index >= count) return;
    inputRef.current?.blur();
    if (presets) {
      const preset = PH_TERRAIN_PRESETS[index];
      updateQuery(preset?.name ?? "", "selection");
      if (preset) onSelectPreset?.(preset);
      else onResetOverview?.();
    } else {
      updateQuery(results[index].primaryName, "selection");
      onSelectLocation(results[index]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      inputRef.current?.blur();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setIsOpen(true);
      if (!count) return;
      setHighlightedIndex(e.key === "ArrowDown"
        ? (active + 1) % count
        : active <= 0 ? count - 1 : active - 1);
    } else if (open && e.key === "Enter") {
      e.preventDefault();
      choose(active);
    }
  };

  const formatType = (item: NominatimResult) => {
    const raw = (item.addressType || item.type).toLowerCase();
    if (raw === "state") return "province";
    if (raw === "suburb" || raw === "quarter" || raw === "neighbourhood" || raw === "village") {
      return "barangay";
    }
    return raw.replace(/_/g, " ");
  };

  const activeId = open && active >= 0 ? `ph-option-${active}` : undefined;

  return (
    <div
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setIsOpen(false);
        }
      }}
      className="pointer-events-auto relative w-full text-[#f4efdf]"
    >
      <div className="map-instrument atlas-search rounded-md">
        <header className="flex border-b border-(--ink-hairline) pl-3 pr-1 min-h-11 items-center justify-between gap-1">
          <h1 className="flex items-center gap-2 font-serif text-[19px] leading-none font-semibold tracking-tight sm:text-[21px]">
            <svg viewBox="0 0 40 34" className="w-7 shrink-0" aria-hidden="true">
              <circle cx="28" cy="8" r="5" fill="var(--ochre)" />
              <path d="M1 27 15 4l9 15 5-6 10 14H1Z" fill="currentColor" />
              <path d="m15 10-1 9-8 8h9l5-8Zm14 8-2 6-5 3h13Z" fill="var(--ink-surface)" />
              <path d="M5 31h30" stroke="var(--ochre)" strokeWidth="2" />
            </svg>
            Mga Lupain
          </h1>
          {onSelectPreset && (
            <button
              ref={exploreRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={browsing}
              aria-controls={browsing ? "explore-browser" : undefined}
              onClick={() => {
                if (mobileControlsOpen) onToggleMobileControls?.();
                if (!browsing) onExploreOpen?.();
                setIsOpen(!browsing);
                setExploring(true);
                setHighlightedIndex(-1);
              }}
              className="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-(--bone) hover:bg-(--recess) aria-expanded:bg-(--recess)"
            >
              <Compass className="text-(--ochre)" size={17} /> Explore
            </button>
          )}
        </header>

        <div className="flex gap-2">
          <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-b-md lg:rounded-none pl-3 text-(--ash) focus-within:inset-ring-2 focus-within:inset-ring-(--ochre)">
            {isLoading ? <Loader2 size={17} className="shrink-0 animate-spin" /> : <Search size={17} className="shrink-0" />}
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={open ? "ph-search-listbox" : undefined}
              aria-activedescendant={activeId}
              aria-keyshortcuts="/"
              maxLength={100}
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              value={displayQuery}
              onChange={(e) => updateQuery(e.target.value)}
              onFocus={(event) => {
                openSearch();
                if (selected) event.target.select();
              }}
              onClick={() => setIsOpen(true)}
              onKeyDown={handleKeyDown}
              placeholder="Search the Philippines"
              aria-label="Search Philippine locations"
              className="min-w-0 flex-1 bg-transparent text-base text-(--bone) placeholder:text-(--ash) focus:outline-none sm:text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {displayQuery ? (
              <button
                type="button"
                onClick={() => {
                  updateQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="grid size-11 shrink-0 place-items-center hover:text-(--ochre)"
              >
                <X size={17} />
              </button>
            ) : (
              <kbd className="mr-2 hidden rounded border border-(--ink-hairline) px-1.5 text-xs sm:pointer-fine:block">/</kbd>
            )}
          </div>
          {onToggleMobileControls && (
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onToggleMobileControls();
              }}
              aria-label="Toggle map and relief controls"
              aria-expanded={mobileControlsOpen}
              className="grid size-11 shrink-0 place-items-center border-l border-(--ink-hairline) aria-expanded:text-(--ochre) sm:hidden"
            >
              {mobileControlsOpen ? <X size={19} /> : <SlidersHorizontal size={19} />}
            </button>
          )}
        </div>
      </div>
      {browsing && onSelectPreset && (
        <ExploreBrowser
          unit={unit}
          onClose={closeBrowser}
          onVisit={(preset) => {
            updateQuery(preset.shortName, "tour");
            onSelectPreset(preset);
          }}
          onChoose={(preset) => {
            updateQuery(preset.shortName, "selection");
            closeBrowser();
            onSelectPreset(preset);
          }}
          onOverview={onResetOverview && (() => {
            updateQuery("", "selection");
            closeBrowser();
            onResetOverview();
          })}
        />
      )}
      {showLabel && activeLabel && !isOpen && (
        <p className="mt-2 w-fit max-w-full truncate rounded-md bg-[#10232b] px-3 py-2 text-sm">{activeLabel}</p>
      )}
      {open && (
        <div
          ref={popupRef}
          className="absolute inset-x-0 top-full mt-1.5 max-h-[min(48dvh,var(--available,calc(100dvh-160px)),24rem)] overflow-y-auto overscroll-contain rounded-[10px] border border-[#466069] bg-[#10232b] text-sm"
        >
          <div className="flex justify-between px-3 py-2 text-xs font-medium text-[#b4c4c5]">
            {presets ? "Explore terrain" : <>Philippines only <span>OpenStreetMap</span></>}
          </div>
          {!presets && !count && (
            <p role="status" className="px-3 pb-3 wrap-anywhere">
              {error || (isLoading ? "Searching…" : `No matches in the Philippines for “${query.trim()}”`)}
            </p>
          )}
          <ul
            key={presets ? "terrain" : query}
            ref={listRef}
            id="ph-search-listbox"
            role="listbox"
            aria-label={presets ? "Terrain destinations" : "Matching Philippine locations"}
            onKeyDown={handleKeyDown}
            className="divide-y divide-[#344952] border-t border-[#344952] outline-none"
          >
            {Array.from({ length: count }, (_, index) => {
              const preset = presets ? PH_TERRAIN_PRESETS[index] : undefined;
              const item = presets ? undefined : results[index];
              return (
                <li
                  key={preset?.id ?? item?.placeId ?? "overview"}
                  id={`ph-option-${index}`}
                  role="option"
                  aria-selected={active === index}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(index)}
                  className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-3 py-2 hover:bg-[#213942] aria-selected:bg-[#2c464f]"
                >
                  <span className="min-w-0 font-medium wrap-anywhere">
                    {preset?.shortName ?? item?.primaryName ?? "Full Philippines"}
                    <span className="block text-xs font-normal text-[#b4c4c5]">
                      {preset?.region ?? item?.secondaryName}
                    </span>
                  </span>
                  <span className="max-w-1/3 text-right text-[13px] font-medium wrap-anywhere text-[#efb574] capitalize tabular-nums">
                    {preset ? formatElevation(preset.elevationMeters, unit) : item ? formatType(item) : <Compass size={17} />}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
});

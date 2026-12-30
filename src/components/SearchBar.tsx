"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Compass, Loader2, Mountain, Search, SlidersHorizontal, X } from "lucide-react";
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
  onResetOverview?: () => void;
  unit?: ElevationUnit;
  activeLabel?: string | null;
  mobileControlsOpen?: boolean;
  onToggleMobileControls?: () => void;
}

export const SearchBar = memo(function SearchBar({
  onSelectLocation,
  onSelectPreset,
  onResetOverview,
  unit = "m",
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
  const abortRef = useRef<AbortController | null>(null);
  const suppressNextFetchRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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
      setIsOpen(true);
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
    if (suppressNextFetchRef.current) {
      suppressNextFetchRef.current = false;
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
      abortRef.current = null;
      setResults([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    const timeout = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsLoading(true);
      setError(null);

      try {
        const { searchPhilippinesLocations } = await import("@/lib/geocoder");
        if (controller.signal.aborted) return;
        const items = await searchPhilippinesLocations(trimmed, controller.signal);
        if (controller.signal.aborted) return;
        setResults(items);
        setIsOpen(true);
        setHighlightedIndex(items.length > 0 ? 0 : -1);
      } catch (err) {
        if ((err as Error).name !== "AbortError" && !controller.signal.aborted) {
          const message =
            err instanceof Error && err.name === "NominatimError"
              ? err.message
              : "Geocoder unavailable. Try again.";
          setError(message);
          setResults([]);
          setIsOpen(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 320);

    return () => window.clearTimeout(timeout);
  }, [query]);

  const handleSelect = (item: NominatimResult) => {
    abortRef.current?.abort();
    abortRef.current = null;
    suppressNextFetchRef.current = true;
    setQuery(item.primaryName);
    setIsOpen(false);
    setIsLoading(false);
    setHighlightedIndex(-1);
    inputRef.current?.blur();
    onSelectLocation(item);
  };

  const handlePresetClick = (preset: TerrainPreset) => {
    abortRef.current?.abort();
    abortRef.current = null;
    suppressNextFetchRef.current = true;
    setQuery(preset.name);
    setResults([]);
    setError(null);
    setIsOpen(false);
    setIsLoading(false);
    setHighlightedIndex(-1);
    inputRef.current?.blur();
    onSelectPreset?.(preset);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }

    if (!isOpen && e.key === "Enter" && results.length > 0) {
      e.preventDefault();
      handleSelect(results[Math.max(0, Math.min(highlightedIndex, results.length - 1))]);
      return;
    }

    if (!isOpen || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === "Enter" && highlightedIndex >= 0) {
      e.preventDefault();
      const target = results[Math.min(highlightedIndex, results.length - 1)];
      if (target) handleSelect(target);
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

  return (
    <div ref={containerRef} className="pointer-events-auto relative w-full sm:max-w-[320px]">
      {/* Editorial atlas masthead */}
      <div className="mb-1.5 flex items-center gap-2 px-0.5 sm:mb-2 sm:gap-2.5">
        <span className="flex shrink-0 items-center gap-2">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 256 256"
            className="h-5 w-5 shrink-0 sm:h-[22px] sm:w-[22px]"
            aria-hidden="true"
          >
            <path
              fill="#ede7db"
              d="M 27.77 168.23 A 108 108 0 1 1 232.24 156.24 L 176 100 L 146 130 L 106 90 Z"
            />
            <path
              fill="#d4955a"
              d="M 38.12 187.88 L 106 120 L 146 160 L 176 130 L 223.82 177.82 A 108 108 0 0 1 206.34 202.34 L 176 172 L 146 202 L 106 162 L 57.87 210.13 A 108 108 0 0 1 38.12 187.88 Z"
            />
            <path
              fill="#ede7db"
              d="M 75.58 222.42 L 106 192 L 148.11 234.11 A 108 108 0 0 1 75.58 222.42 Z"
            />
          </svg>
          <h1 className="whitespace-nowrap font-serif text-[20px] leading-none font-medium tracking-[-0.015em] text-[#f3ede1] sm:text-[22px]">
            Mga Lupain
          </h1>
        </span>
        <span className="h-3 w-px shrink-0 bg-[#ede7db]/20" aria-hidden="true" />
        <p className="min-w-0 truncate text-[11px] font-medium text-[#9b9589] sm:text-[11.5px]">
          {activeLabel ? activeLabel : "Philippine Relief & Boundary Atlas"}
        </p>
      </div>

      {/* Search row + inline mobile controls trigger */}
      <div className="flex items-stretch gap-1.5">
        <div className="atlas-panel flex min-h-[42px] flex-1 items-center gap-2 rounded-[3px] px-3 py-2 transition-colors focus-within:border-[#d4955a]/70 sm:min-h-0">
          {isLoading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#d4955a] sm:h-3.5 sm:w-3.5" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-[#8c877c] sm:h-3.5 sm:w-3.5" />
          )}
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={isOpen && (results.length > 0 || Boolean(error))}
            aria-controls="ph-search-listbox"
            aria-activedescendant={
              isOpen && highlightedIndex >= 0 && results[highlightedIndex]
                ? `ph-search-option-${results[highlightedIndex].placeId}`
                : undefined
            }
            maxLength={100}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsOpen(true);
            }}
            onFocus={() => {
              setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search city, barangay, mountain…"
            aria-label="Search Philippine locations"
            className="w-full bg-transparent text-base text-[#ede7db] placeholder:text-[#7c776d] focus:outline-none sm:text-[13px] [&::-webkit-search-cancel-button]:hidden"
          />
          {!query && (
            <kbd
              title="Press / anywhere to search"
              className="hidden shrink-0 rounded-[2px] border border-[#ede7db]/15 bg-[#0c0c0b]/70 px-1.5 py-0.5 font-mono text-[9.5px] text-[#7c776d] sm:inline-block"
            >
              /
            </kbd>
          )}
          {query && (
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                abortRef.current = null;
                setQuery("");
                setResults([]);
                setError(null);
                setIsLoading(false);
                setIsOpen(true);
                setHighlightedIndex(-1);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="flex h-7 w-7 items-center justify-center text-[#8c877c] transition-colors hover:text-[#ede7db] sm:h-auto sm:w-auto sm:p-0.5"
            >
              <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          )}
        </div>

        {/* Mobile-only compact Map & Relief drawer button */}
        {onToggleMobileControls && (
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              onToggleMobileControls();
            }}
            aria-label="Toggle map and relief controls"
            aria-expanded={mobileControlsOpen}
            className={`atlas-panel flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[3px] transition-colors sm:hidden ${
              mobileControlsOpen
                ? "border-[#d4955a] bg-[#d4955a]/20 text-[#f3ede1]"
                : "text-[#cfc8ba] active:bg-[#ede7db]/10"
            }`}
          >
            {mobileControlsOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <SlidersHorizontal className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Quick-jump destinations when input is focused and empty */}
      {isOpen && query.trim().length < 2 && !error && onSelectPreset && (
        <div className="atlas-panel mt-1.5 overflow-hidden rounded-[3px]">
          <div className="flex items-center justify-between border-b border-[#ede7db]/10 px-3 py-1.5">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#9b9589]">
              <Mountain className="h-3 w-3 text-[#d4955a]" />
              Quick jump
            </span>
            {onResetOverview && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setQuery("");
                  inputRef.current?.blur();
                  onResetOverview();
                }}
                className="flex items-center gap-1 text-[11px] font-medium text-[#d4955a] transition-colors hover:text-[#f3ede1]"
              >
                <Compass className="h-3 w-3" />
                Full Philippines
              </button>
            )}
          </div>
          <div className="grid max-h-[42dvh] grid-cols-2 gap-px overflow-y-auto bg-[#ede7db]/8 sm:max-h-64">
            {PH_TERRAIN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset)}
                className="flex flex-col items-start justify-between bg-[#141413]/95 px-2.5 py-2 text-left transition-colors hover:bg-[#1e1d1b] active:bg-[#262522]"
              >
                <span className="w-full truncate text-[12px] font-medium text-[#f3ede1]">
                  {preset.shortName}
                </span>
                <span className="mt-0.5 flex w-full items-center justify-between gap-1 text-[10.5px] text-[#8c877c]">
                  <span className="truncate">{preset.region.split("/")[0]?.trim()}</span>
                  <span className="shrink-0 font-medium tabular-nums text-[#d4955a]">
                    {formatElevation(preset.elevationMeters, unit)}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <div className="border-t border-[#ede7db]/8 bg-[#0c0c0b]/70 px-3 py-1.5 text-[10.5px] text-[#7c776d]">
            Type any city, province, barangay, or island
          </div>
        </div>
      )}

      {/* Results list */}
      {isOpen && (query.trim().length >= 2 || error) && (
        <div className="atlas-panel mt-1.5 overflow-hidden rounded-[3px]">
          {error ? (
            <div className="px-3 py-3 text-xs text-[#e08a7a]">{error}</div>
          ) : results.length === 0 && !isLoading ? (
            <div className="px-3 py-3 text-xs text-[#8c877c]">
              No matches in the Philippines for &ldquo;{query.trim()}&rdquo;
            </div>
          ) : (
            <ul
              id="ph-search-listbox"
              role="listbox"
              aria-label="Matching Philippine locations"
              className="max-h-[45dvh] divide-y divide-[#ede7db]/8 overflow-y-auto sm:max-h-64"
            >
              {results.map((item, idx) => {
                const isHighlighted = idx === highlightedIndex;
                return (
                  <li
                    key={item.placeId}
                    id={`ph-search-option-${item.placeId}`}
                    role="option"
                    aria-selected={isHighlighted}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`flex min-h-[46px] w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors sm:min-h-0 sm:items-baseline sm:py-2 ${
                        isHighlighted ? "bg-[#ede7db]/10" : "hover:bg-[#ede7db]/5 active:bg-[#ede7db]/12"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium text-[#f3ede1] sm:text-[13px]">
                          {item.primaryName}
                        </span>
                        <span className="block truncate text-[11px] text-[#938d82]">
                          {item.secondaryName}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] font-medium capitalize text-[#d4955a]/90">
                        {formatType(item)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex items-center justify-between border-t border-[#ede7db]/8 bg-[#0c0c0b]/70 px-3 py-1.5 text-[10.5px] text-[#7c776d]">
            <span>Philippines only</span>
            <span>OpenStreetMap</span>
          </div>
        </div>
      )}
    </div>
  );
});

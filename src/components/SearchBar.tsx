"use client";

import { useEffect, useRef, useState } from "react";
import { Compass, Loader2, MapPin, Mountain, Search, X } from "lucide-react";
import { searchPhilippinesLocations, type NominatimResult } from "@/lib/geocoder";

interface SearchBarProps {
  onSelectLocation: (result: NominatimResult) => void;
  activeLabel?: string | null;
}

export function SearchBar({ onSelectLocation, activeLabel }: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      abortRef.current?.abort();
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
        const items = await searchPhilippinesLocations(trimmed, controller.signal);
        setResults(items);
        setIsOpen(true);
        setHighlightedIndex(items.length > 0 ? 0 : -1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Could not reach Nominatim. Try again.");
          setResults([]);
          setIsOpen(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 340);

    return () => window.clearTimeout(timeout);
  }, [query]);

  const handleSelect = (item: NominatimResult) => {
    setQuery(item.primaryName);
    setIsOpen(false);
    setHighlightedIndex(-1);
    onSelectLocation(item);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === "Enter" && highlightedIndex >= 0) {
      e.preventDefault();
      handleSelect(results[highlightedIndex]);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  const formatTypeBadge = (item: NominatimResult) => {
    const raw = item.type.replace(/_/g, " ");
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  };

  return (
    <div ref={containerRef} className="pointer-events-auto relative w-full max-w-sm">
      {/* Brand header pill */}
      <div className="mb-2 flex items-center gap-2 px-1">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/35 bg-sky-500/15 text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.2)] backdrop-blur-md">
          <Mountain className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-xs font-semibold tracking-[0.14em] text-slate-100 uppercase">
            PH Terrain 3D
          </h1>
          <p className="truncate text-[11px] text-slate-400">
            {activeLabel ? activeLabel : "Philippine Archipelago Elevation Explorer"}
          </p>
        </div>
      </div>

      {/* Search input */}
      <div className="glass-panel flex items-center gap-2 rounded-xl px-3.5 py-2.5 transition-colors focus-within:border-sky-400/50 focus-within:ring-1 focus-within:ring-sky-400/30">
        {isLoading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
        ) : (
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
        )}
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length >= 2) setIsOpen(true);
          }}
          onFocus={() => {
            if (results.length > 0 || error) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search PH city, barangay, peak, island…"
          aria-label="Search Philippine locations"
          className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-400/80 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setError(null);
              setIsOpen(false);
            }}
            aria-label="Clear search"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Results dropdown */}
      {isOpen && (query.trim().length >= 2 || error) && (
        <div className="glass-panel mt-2 overflow-hidden rounded-xl shadow-2xl">
          {error ? (
            <div className="px-3.5 py-3 text-xs text-rose-300">{error}</div>
          ) : results.length === 0 && !isLoading ? (
            <div className="px-3.5 py-3 text-xs text-slate-400">
              No Philippine locations found for &ldquo;{query.trim()}&rdquo;
            </div>
          ) : (
            <ul className="max-h-72 divide-y divide-white/5 overflow-y-auto py-1">
              {results.map((item, idx) => {
                const isPeak =
                  item.type === "peak" ||
                  item.type === "volcano" ||
                  item.category === "natural";
                const isHighlighted = idx === highlightedIndex;
                return (
                  <li key={item.placeId}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                        isHighlighted ? "bg-sky-500/15" : "hover:bg-white/5"
                      }`}
                    >
                      <span className="mt-0.5 shrink-0 text-sky-400">
                        {isPeak ? (
                          <Mountain className="h-3.5 w-3.5" />
                        ) : (
                          <MapPin className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-slate-100">
                            {item.primaryName}
                          </span>
                          <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                            {formatTypeBadge(item)}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-400">
                          {item.secondaryName}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex items-center justify-between border-t border-white/5 bg-slate-950/50 px-3.5 py-1.5 text-[10px] text-slate-500">
            <span className="flex items-center gap-1">
              <Compass className="h-3 w-3 text-sky-400/70" />
              Restricted to Philippines (PH)
            </span>
            <span>OpenStreetMap Nominatim</span>
          </div>
        </div>
      )}
    </div>
  );
}

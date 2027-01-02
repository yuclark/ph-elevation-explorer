"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2, LocateFixed, Navigation, RotateCcw } from "lucide-react";
import { getDestinationById } from "@/lib/explore-collections";
import type { FieldProps, SurveyMode } from "./FieldTools";
import type * as MapLibre from "maplibre-gl";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  MapMouseEvent,
  RasterTileSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  PH_ALL_PROVINCES_BOUNDS,
  PH_CAMERA_MAX_BOUNDS,
  PH_INITIAL_VIEW,
  PH_MAX_ZOOM,
  PH_MIN_ZOOM,
  type AnalysisMode,
  type BasemapId,
  type ElevationUnit,
  type FloodSubMode,
  type PlaceLabelsMode,
  type TemperatureUnit,
  type TerrainPreset,
} from "@/lib/ph-presets";
import type { NominatimResult } from "@/lib/geocoder";
import {
  parseUrlAnalysisState,
  parseUrlLocationState,
  replaceUrlAnalysisState,
  replaceUrlLocationState,
} from "@/lib/url-state";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import {
  buildPhilippinesMapStyle,
  CLICKABLE_PLACE_LAYER_IDS,
  createSpotBadgeImage,
  getBuildingsColorExpression,
  getContourLabelExpression,
  getPlaceLayerVisibility,
  getPlaceTierColor,
  getSpotLabelExpression,
  LAYER_IDS,
  NON_BARANGAY_PLACE_LAYER_IDS,
  OFFICIAL_BARANGAY_ONLY_LAYER_IDS,
  SOURCE_IDS,
  SPOT_BADGE_IMAGE_ID,
  SUBDIVISION_OVERLAY_LAYER_IDS,
} from "@/lib/map-style";
import {
  formatPlaceTierLabel,
  mapOsmClassToTier,
  type PlaceTier,
} from "@/lib/place-tier";
import type {
  ClickedPlaceTarget,
  ParentRegionChip,
  ResolvedPlaceBoundary,
  SelectedBoundaryCollection,
} from "@/lib/place-boundaries";
import type {
  DistrictSubdivisionGroup,
  SubdivisionItem,
  SubdivisionListResult,
} from "@/lib/psgc-boundaries";
import type {
  BuiltSubdivisionOverlay,
  SubdivisionViewMode,
} from "@/lib/subdivision-map";
import type {
  LocationTrackerMode,
  TrackedLocationFix,
} from "@/lib/location-tracker";
import {
  getLoadedCoastlineIndex,
  loadPhilippineCoastlineIndex,
  offlineLand,
  queryNearestCoastDistance,
} from "@/lib/coast-distance";
import {
  EMPTY_SPOT_COLLECTION,
  queryTrueElevationMeters,
  sampleViewportSpotElevations,
} from "@/lib/spot-elevation";
import {
  registerSmoothTerrariumProtocol,
  sampleDemMetricsAtLngLat,
  type DemPointMetrics,
} from "@/lib/smooth-terrarium";
import {
  PH_CONTOUR_TILE_URL,
  registerLazyContourProtocol,
} from "@/lib/lazy-contour";
import {
  assessFloodExposure,
  buildFloodOverlayTileUrl,
  DEFAULT_FLOOD_DEPTH_M,
  registerFloodOverlayProtocol,
} from "@/lib/flood-overlay";
import {
  buildUrbanHeatTileUrl,
  classifyPagasaHeatIndex,
  computeHeatIndexC,
  computeTerrainAdjustedTempC,
  DEFAULT_BASELINE_ELEV_M,
  DEFAULT_BASELINE_TEMP_C,
  registerUrbanHeatProtocol,
} from "@/lib/urban-heat";
import type { WeatherSnapshot } from "@/lib/weather-client";
import { SearchBar } from "./SearchBar";
import { ControlsPanel } from "./ControlsPanel";
import { ElevationHud, type CursorTelemetry, type HudHeatSummary } from "./ElevationHud";
import type { StreetViewPoint } from "./StreetViewCard";
import type { SelectedPlaceState } from "./PlaceRegionCard";
import type { SubdivisionPanelState } from "./SubdivisionSidebar";

const StreetViewCard = dynamic(
  () => import("./StreetViewCard").then((m) => m.StreetViewCard),
  { ssr: false }
);
const PlaceRegionCard = dynamic(
  () => import("./PlaceRegionCard").then((m) => m.PlaceRegionCard),
  { ssr: false }
);
const LocationTrackerCard = dynamic(
  () => import("./LocationTrackerCard").then((m) => m.LocationTrackerCard),
  { ssr: false }
);
const SubdivisionSidebar = dynamic(
  () => import("./SubdivisionSidebar").then((m) => m.SubdivisionSidebar),
  { ssr: false }
);

const EMPTY_SUBDIVISION_ITEMS: SubdivisionItem[] = [];
const EMPTY_GEOJSON: FeatureCollection = { type: "FeatureCollection", features: [] };
const EMPTY_OVERLAY: BuiltSubdivisionOverlay = {
  fills: { type: "FeatureCollection", features: [] },
  outerBorders: { type: "FeatureCollection", features: [] },
  internalBorders: { type: "FeatureCollection", features: [] },
  labels: { type: "FeatureCollection", features: [] },
  colorByGroupCode: {},
};
const POP_FORMAT = new Intl.NumberFormat("en-US");
function formatPop(pop: number | null | undefined): string {
  if (typeof pop !== "number" || !Number.isFinite(pop) || pop < 0) return "";
  return POP_FORMAT.format(Math.round(pop));
}

function buildBoundaryGeoJSON(
  boundary: ResolvedPlaceBoundary | null
): SelectedBoundaryCollection {
  if (!boundary) return { type: "FeatureCollection", features: [] };
  const feature: Feature<
    Polygon | MultiPolygon,
    { name: string; tier: PlaceTier; approximate: boolean }
  > = {
    type: "Feature",
    geometry: boundary.geometry,
    properties: {
      name: boundary.name,
      tier: boundary.tier,
      approximate: boundary.isApproximate,
    },
  };
  return { type: "FeatureCollection", features: [feature] };
}

let psgcModPromise: Promise<typeof import("@/lib/psgc-boundaries")> | null = null;
let psgcModCache: typeof import("@/lib/psgc-boundaries") | null = null;
function loadPsgcBoundaries() {
  if (!psgcModPromise) {
    psgcModPromise = import("@/lib/psgc-boundaries").then((m) => {
      psgcModCache = m;
      return m;
    });
  }
  return psgcModPromise;
}

let placeModPromise: Promise<typeof import("@/lib/place-boundaries")> | null = null;
function loadPlaceBoundaries() {
  if (!placeModPromise) {
    placeModPromise = import("@/lib/place-boundaries");
  }
  return placeModPromise;
}

let geocoderModPromise: Promise<typeof import("@/lib/geocoder")> | null = null;
function loadGeocoder() {
  if (!geocoderModPromise) {
    geocoderModPromise = import("@/lib/geocoder");
  }
  return geocoderModPromise;
}

let locationModPromise: Promise<typeof import("@/lib/location-tracker")> | null = null;
let locationModCache: typeof import("@/lib/location-tracker") | null = null;
function loadLocationTracker() {
  if (!locationModPromise) {
    locationModPromise = import("@/lib/location-tracker").then((m) => {
      locationModCache = m;
      return m;
    });
  }
  return locationModPromise;
}

let weatherModPromise: Promise<typeof import("@/lib/weather-client")> | null = null;
let weatherModCache: typeof import("@/lib/weather-client") | null = null;
function loadWeatherClient() {
  if (!weatherModPromise) {
    weatherModPromise = import("@/lib/weather-client").then((m) => {
      weatherModCache = m;
      return m;
    });
  }
  return weatherModPromise;
}

function getZoomUiBucket(z: number): number {
  if (z < 9) return 0;
  if (z < 10.5) return 1;
  if (z < 11) return 2;
  if (z < 12) return 3;
  if (z < 13) return 4;
  if (z < 13.5) return 5;
  if (z < 14) return 6;
  return 7;
}

const Survey = dynamic(() => import("./Survey").then(m => m.Survey), { ssr: false, loading: () => <p className="fixed bottom-12 left-4 atlas-panel p-3">Loading survey…</p> });

function overviewPadding(width: number, height: number) {
  if (width < 640) {
    const inset = Math.min(150, Math.round(height * 0.19));
    return { top: inset, bottom: inset + 24, left: 12, right: 42 };
  }
  const inset = Math.min(width > 960 ? 42 : 110, Math.round(height * 0.14));
  return { top: inset, bottom: inset, left: 56, right: 56 };
}

export function PhilippinesElevationExplorer() {
  const [maplibregl, setRenderer] = useState<typeof MapLibre | null>(null);
  const [rendererFailed, setRendererFailed] = useState(false);
  const [showOverview, setShowOverview] = useState(true);

  // The static atlas and search shell can paint independently of the WebGL bundle.
  useEffect(() => {
    let cancelled = false;
    import("maplibre-gl").then(
      (renderer) => { if (!cancelled) setRenderer(renderer); },
      () => { if (!cancelled) setRendererFailed(true); }
    );
    return () => { cancelled = true; };
  }, []);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const isLoadedRef = useRef(false);
  const searchMarkerRef = useRef<MapLibre.Marker | null>(null);
  const streetViewMarkerRef = useRef<MapLibre.Marker | null>(null);
  const lockedMarkerRef = useRef<MapLibre.Marker | null>(null);
  const spotTimerRef = useRef<number | null>(null);
  const officialBarangayTimerRef = useRef<number | null>(null);
  const officialBarangayAbortRef = useRef<AbortController | null>(null);
  const mouseRafRef = useRef<number | null>(null);
  const lastSpotCountRef = useRef<number>(0);
  const boundaryAbortRef = useRef<AbortController | null>(null);
  const subdivisionAbortRef = useRef<AbortController | null>(null);
  const subdivisionOverlayAbortRef = useRef<AbortController | null>(null);
  const districtBarangaysAbortRef = useRef<AbortController | null>(null);
  const subdivisionPolygonsRef = useRef<Map<string, Polygon | MultiPolygon>>(new Map());
  const hasSubdivisionOverlayRef = useRef<boolean>(false);
  const geoWatchIdRef = useRef<number | null>(null);
  const geoBarangayAbortRef = useRef<AbortController | null>(null);
  const lastGeoBarangayLookupRef = useRef<{ lng: number; lat: number } | null>(null);
  const weatherAbortRef = useRef<AbortController | null>(null);
  const weatherTimerRef = useRef<number | null>(null);
  const demSampleAbortRef = useRef<AbortController | null>(null);
  const floodTileTimerRef = useRef<number | null>(null);
  const lastHeatTileUrlRef = useRef<string>("");
  const lastFloodTileUrlRef = useRef<string>("");
  const analysisUrlHydratedRef = useRef<boolean>(false);

  const [basemap, setBasemap] = useState<BasemapId>("dark-topo");
  const [unit, setUnit] = useState<ElevationUnit>("m");
  const [tempUnit, setTempUnit] = useState<TemperatureUnit>("c");
  const [exaggeration, setExaggeration] = useState<number>(1.5);
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("off");
  const [floodSubMode, setFloodSubMode] = useState<FloodSubMode>("rise");
  const [floodDepthMeters, setFloodDepthMeters] = useState<number>(DEFAULT_FLOOD_DEPTH_M);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.78);
  const [weatherSnapshot, setWeatherSnapshot] = useState<WeatherSnapshot | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);
  const [analysisDemMetrics, setAnalysisDemMetrics] = useState<DemPointMetrics | null>(null);
  const [viewportCenter, setViewportCenter] = useState<[number, number]>(
    PH_INITIAL_VIEW.center
  );
  const [showContours, setShowContours] = useState<boolean>(true);
  const [showSpotBadges, setShowSpotBadges] = useState<boolean>(true);
  const [showTerrain, setShowTerrain] = useState<boolean>(true);
  const [showBuildings, setShowBuildings] = useState<boolean>(true);
  const [showSubdivisionMap, setShowSubdivisionMap] = useState<boolean>(false);
  const [subdivisionViewMode, setSubdivisionViewMode] =
    useState<SubdivisionViewMode>("standard");
  const [subdivisionMapLoading, setSubdivisionMapLoading] = useState<boolean>(false);
  const [subdivisionColorMap, setSubdivisionColorMap] = useState<Record<string, string>>({});
  const [hasSubdivisionOverlay, setHasSubdivisionOverlay] = useState<boolean>(false);
  const [placeLabelsMode, setPlaceLabelsMode] = useState<PlaceLabelsMode>("all");
  const [showCoastDistance, setShowCoastDistance] = useState<boolean>(true);
  const [coastIndexReady, setCoastIndexReady] = useState<boolean>(false);
  const [mobileControlsOpen, setMobileControlsOpen] = useState<boolean>(false);
  const [streetViewMode, setStreetViewMode] = useState<boolean>(false);
  const [streetViewPoint, setStreetViewPoint] = useState<StreetViewPoint | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<SelectedPlaceState | null>(null);
  const [subdivisionPanel, setSubdivisionPanel] =
    useState<SubdivisionPanelState | null>(null);
  const [hoveredPlace, setHoveredPlace] = useState<{
    name: string;
    tier: PlaceTier;
    actionHint?: string;
    population?: number | null;
    parentLabel?: string;
    subName?: string;
    subPopulation?: number | null;
    swatchColor?: string;
    isSpecialArea?: boolean;
    isSubdivisionHover?: boolean;
    screenX?: number;
    screenY?: number;
  } | null>(null);
  const [locationMode, setLocationMode] = useState<LocationTrackerMode>("off");
  const [locationFix, setLocationFix] = useState<TrackedLocationFix | null>(null);
  const [locationBarangay, setLocationBarangay] = useState<ResolvedPlaceBoundary | null>(
    null
  );
  const [locationError, setLocationError] = useState<string | null>(null);
  const [calibratingLocation, setCalibratingLocation] = useState<boolean>(false);

  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [spotBadgeCount, setSpotBadgeCount] = useState<number>(0);
  const [officialCityCount, setOfficialCityCount] = useState<number>(0);
  const [officialCitiesLoading, setOfficialCitiesLoading] = useState<boolean>(false);
  const [officialBarangayCount, setOfficialBarangayCount] = useState<number>(0);
  const [officialBarangaysLoading, setOfficialBarangaysLoading] = useState<boolean>(false);
  const [readyMap, setReadyMap] = useState<MapLibreMap | null>(null);
  const mapReady = Boolean(readyMap);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let disposed = false;
    const sync = () => {
      setOffline(!navigator.onLine);
      if (!readyMap) return;
      if (navigator.onLine) {
        if (readyMap.getLayer("saved-land")) {
          readyMap.removeLayer("saved-land");
          readyMap.removeSource("saved-land");
          readyMap.setPaintProperty("relief-land", "background-color", "#769581");
        }
        return;
      }
      void offlineLand().then(data => {
        if (disposed || navigator.onLine || readyMap.getLayer("saved-land")) return;
        readyMap.addSource("saved-land", { type: "geojson", data });
        readyMap.addLayer({
          id: "saved-land", type: "fill", source: "saved-land",
          paint: { "fill-color": "#769581" },
        }, LAYER_IDS.darkTopo);
        readyMap.setPaintProperty("relief-land", "background-color", "#071c2b");
      }).catch(() => { /* No local coastline saved on this device. */ });
    };
    sync();
    window.addEventListener("offline", sync);
    window.addEventListener("online", sync);
    return () => {
      disposed = true;
      window.removeEventListener("offline", sync);
      window.removeEventListener("online", sync);
    };
  }, [readyMap]);
  const [survey, setSurvey] = useState<SurveyMode | null>(null);
  const surveying = useRef(false);
  const closeSurvey = useCallback(() => {
    surveying.current = false;
    setSurvey(null);
  }, []);

  const clickablePlaces = true;
  const barangaysOnly = placeLabelsMode === "barangays";

  const [camera, setCamera] = useState({
    zoom: PH_INITIAL_VIEW.zoom,
    pitch: PH_INITIAL_VIEW.pitch,
    bearing: PH_INITIAL_VIEW.bearing,
  });
  const [cursor, setCursor] = useState<CursorTelemetry | null>(null);
  const [lockedTelemetry, setLockedTelemetry] = useState<CursorTelemetry | null>(null);

  const showTerrainRef = useRef(showTerrain);
  const showSpotBadgesRef = useRef(showSpotBadges);
  const streetViewModeRef = useRef(streetViewMode);
  const placeLabelsModeRef = useRef<PlaceLabelsMode>(placeLabelsMode);
  const clickablePlacesRef = useRef(clickablePlaces);
  const barangaysOnlyRef = useRef(barangaysOnly);
  const showCoastDistanceRef = useRef(showCoastDistance);
  const locationModeRef = useRef<LocationTrackerMode>(locationMode);
  const locationFixRef = useRef<TrackedLocationFix | null>(locationFix);
  const calibratingLocationRef = useRef<boolean>(calibratingLocation);
  const analysisModeRef = useRef<AnalysisMode>(analysisMode);
  const subdivisionPanelRef = useRef<SubdivisionPanelState | null>(subdivisionPanel);
  const showSubdivisionMapRef = useRef<boolean>(showSubdivisionMap);
  useEffect(() => {
    showSubdivisionMapRef.current = showSubdivisionMap;
  }, [showSubdivisionMap]);
  useEffect(() => {
    analysisModeRef.current = analysisMode;
  }, [analysisMode]);
  useEffect(() => {
    subdivisionPanelRef.current = subdivisionPanel;
  }, [subdivisionPanel]);
  useEffect(() => {
    showTerrainRef.current = showTerrain;
  }, [showTerrain]);
  useEffect(() => {
    showSpotBadgesRef.current = showSpotBadges;
  }, [showSpotBadges]);
  useEffect(() => {
    placeLabelsModeRef.current = placeLabelsMode;
    clickablePlacesRef.current = true;
    barangaysOnlyRef.current = placeLabelsMode === "barangays";
  }, [placeLabelsMode]);
  useEffect(() => {
    locationModeRef.current = locationMode;
  }, [locationMode]);
  useEffect(() => {
    locationFixRef.current = locationFix;
  }, [locationFix]);
  useEffect(() => {
    calibratingLocationRef.current = calibratingLocation;
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = calibratingLocation
      ? "crosshair"
      : streetViewModeRef.current
      ? "crosshair"
      : "";
  }, [calibratingLocation]);
  useEffect(() => {
    showCoastDistanceRef.current = showCoastDistance;
    if (!showCoastDistance || !mapReady) return;

    let cancelled = false;
    const existing = getLoadedCoastlineIndex();
    if (existing) {
      setCoastIndexReady(true);
      setCursor((prev) =>
        prev
          ? {
              ...prev,
              coast: queryNearestCoastDistance(existing, prev.lng, prev.lat),
            }
          : prev
      );
      setLockedTelemetry((prev) =>
        prev
          ? {
              ...prev,
              coast: queryNearestCoastDistance(existing, prev.lng, prev.lat),
            }
          : prev
      );
      return;
    }

    const startCoastLoad = () => {
      if (cancelled) return;
      void loadPhilippineCoastlineIndex()
        .then((index) => {
          if (cancelled) return;
          setCoastIndexReady(true);
          setCursor((prev) =>
            prev
              ? {
                  ...prev,
                  coast: queryNearestCoastDistance(index, prev.lng, prev.lat),
                }
              : prev
          );
          setLockedTelemetry((prev) =>
            prev
              ? {
                  ...prev,
                  coast: queryNearestCoastDistance(index, prev.lng, prev.lat),
                }
              : prev
          );
        })
        .catch(() => {
          // Keep elevation HUD usable if coastline dataset fails to load
        });
    };

    // Defer 270 KB coastline download + spatial index build until after initial map paint
    let idleHandle: number | null = null;
    let timeoutHandle: number | null = null;
    const win =
      typeof window !== "undefined"
        ? (window as unknown as {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            cancelIdleCallback?: (id: number) => void;
            setTimeout: typeof window.setTimeout;
            clearTimeout: typeof window.clearTimeout;
          })
        : null;
    if (win?.requestIdleCallback) {
      idleHandle = win.requestIdleCallback(startCoastLoad, { timeout: 1200 });
    } else if (win) {
      timeoutHandle = win.setTimeout(startCoastLoad, 150);
    }

    return () => {
      cancelled = true;
      if (idleHandle !== null && win?.cancelIdleCallback) {
        win.cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle !== null && win) {
        win.clearTimeout(timeoutHandle);
      }
    };
  }, [showCoastDistance, mapReady]);

  const computeCoastTelemetry = useCallback((lng: number, lat: number) => {
    if (!showCoastDistanceRef.current) return null;
    const index = getLoadedCoastlineIndex();
    if (!index) return null;
    return queryNearestCoastDistance(index, lng, lat);
  }, []);

  const clearLockedTelemetry = useCallback(() => {
    lockedMarkerRef.current?.remove();
    lockedMarkerRef.current = null;
    setLockedTelemetry(null);
  }, []);
  const setMapCursor = useCallback((map: MapLibreMap | null, cursorValue: string) => {
    if (!map) return;
    map.getCanvas().style.cursor = cursorValue;
    map.getCanvasContainer().style.cursor = cursorValue;
  }, []);

  useEffect(() => {
    streetViewModeRef.current = streetViewMode;
    setMapCursor(mapRef.current, streetViewMode ? "crosshair" : "");
    if (streetViewMode) {
      setHoveredPlace(null);
    }
  }, [streetViewMode, setMapCursor]);

  const setMapBoundaryData = useCallback((boundary: ResolvedPlaceBoundary | null) => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;
    const source = map.getSource(SOURCE_IDS.selectedPlaceBoundary) as
      | GeoJSONSource
      | undefined;
    source?.setData(buildBoundaryGeoJSON(boundary));
  }, []);

  const setMapParentBoundaryData = useCallback((boundary: ResolvedPlaceBoundary | null) => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;
    const source = map.getSource(SOURCE_IDS.selectedParentBoundary) as
      | GeoJSONSource
      | undefined;
    source?.setData(buildBoundaryGeoJSON(boundary));
  }, []);

  const setMapSubdivisionOverlayData = useCallback(
    (
      overlay: BuiltSubdivisionOverlay,
      parentBoundary: ResolvedPlaceBoundary | null = null
    ) => {
      const map = mapRef.current;
      const hasFeatures = overlay.fills.features.length > 0;
      hasSubdivisionOverlayRef.current = hasFeatures;
      setHasSubdivisionOverlay(hasFeatures);
      if (!map || !isLoadedRef.current) return;
      (
        map.getSource(SOURCE_IDS.subdivisionParentBackdrop) as GeoJSONSource | undefined
      )?.setData(hasFeatures && parentBoundary ? buildBoundaryGeoJSON(parentBoundary) : EMPTY_GEOJSON);
      (map.getSource(SOURCE_IDS.subdivisionOverlayFills) as GeoJSONSource | undefined)?.setData(
        overlay.fills
      );
      (
        map.getSource(SOURCE_IDS.subdivisionOverlayOuterBorders) as GeoJSONSource | undefined
      )?.setData(overlay.outerBorders);
      (
        map.getSource(SOURCE_IDS.subdivisionOverlayInternalBorders) as
          | GeoJSONSource
          | undefined
      )?.setData(overlay.internalBorders);
      (
        map.getSource(SOURCE_IDS.subdivisionOverlayLabels) as GeoJSONSource | undefined
      )?.setData(overlay.labels);
    },
    []
  );

  const setMapUserLocationData = useCallback((fix: TrackedLocationFix | null) => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;
    const pointSource = map.getSource(SOURCE_IDS.userLocation) as
      | GeoJSONSource
      | undefined;
    const accSource = map.getSource(SOURCE_IDS.userLocationAccuracy) as
      | GeoJSONSource
      | undefined;
    if (!fix) {
      pointSource?.setData(EMPTY_GEOJSON);
      accSource?.setData(EMPTY_GEOJSON);
      return;
    }
    const applyGeo = (mod: typeof import("@/lib/location-tracker")) => {
      pointSource?.setData(
        mod.buildUserLocationGeoJSON(fix.lng, fix.lat, fix.accuracyMeters, fix.heading)
      );
      accSource?.setData(
        mod.buildAccuracyCircleGeoJSON(fix.lng, fix.lat, fix.accuracyMeters)
      );
    };
    if (locationModCache) {
      applyGeo(locationModCache);
    } else {
      void loadLocationTracker().then(applyGeo);
    }
  }, []);

  const stopLocationTracking = useCallback(() => {
    if (geoWatchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
    }
    geoBarangayAbortRef.current?.abort();
    geoBarangayAbortRef.current = null;
    lastGeoBarangayLookupRef.current = null;
    setCalibratingLocation(false);
    setLocationMode("off");
    setLocationFix(null);
    setLocationBarangay(null);
    setLocationError(null);
    setMapUserLocationData(null);
  }, [setMapUserLocationData]);

  const applyLocationFix = useCallback(
    (nextFix: TrackedLocationFix, isInitialFly: boolean) => {
      const { lng, lat } = nextFix;
      locationFixRef.current = nextFix;
      setLocationFix(nextFix);
      setLocationError(null);
      setMapUserLocationData(nextFix);

      const map = mapRef.current;
      const targetZoom = locationModCache
        ? locationModCache.getZoomForLocationAccuracy(nextFix.accuracyMeters, nextFix.source)
        : 15;
      if (map) {
        const elevationMeters = queryTrueElevationMeters(map, [lng, lat]);
        setCursor({
          lng,
          lat,
          elevationMeters,
          coast: computeCoastTelemetry(lng, lat),
          source: "gps",
        });

        if (isInitialFly) {
          setLocationMode("following");
          map.flyTo({
            center: [lng, lat],
            zoom: Math.max(map.getZoom(), targetZoom),
            pitch: Math.max(map.getPitch(), nextFix.accuracyMeters <= 350 ? 45 : 25),
            duration: 1300,
          });
        } else if (locationModeRef.current === "following") {
          map.easeTo({
            center: [lng, lat],
            duration: 500,
          });
        }
      } else if (isInitialFly) {
        setLocationMode("following");
      }

      // Only resolve official PSGC barangay when fix is reasonably local (<= 1.5 km) or manually calibrated
      if (nextFix.source !== "manual" && nextFix.accuracyMeters > 1500) {
        setLocationBarangay(null);
        return;
      }

      const prevLookup = lastGeoBarangayLookupRef.current;
      const movedEnough =
        nextFix.source === "manual" ||
        !prevLookup ||
        Math.abs(prevLookup.lng - lng) > 0.0005 ||
        Math.abs(prevLookup.lat - lat) > 0.0005;

      if (movedEnough) {
        lastGeoBarangayLookupRef.current = { lng, lat };
        geoBarangayAbortRef.current?.abort();
        const controller = new AbortController();
        geoBarangayAbortRef.current = controller;
        void loadPsgcBoundaries()
          .then(({ findOfficialBarangayAtPoint }) =>
            findOfficialBarangayAtPoint(lng, lat, controller.signal)
          )
          .then((bgy) => {
            if (!controller.signal.aborted) {
              setLocationBarangay(bgy);
            }
          })
          .catch(() => {
            // Non-fatal: tracking continues even if barangay lookup fails
          });
      }
    },
    [computeCoastTelemetry, setMapUserLocationData]
  );

  const startLocationTracking = useCallback(
    (ignoreSavedPin = false) => {
      if (geoWatchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
        geoWatchIdRef.current = null;
      }

      setCalibratingLocation(false);
      setLocationError(null);

      void loadLocationTracker().then((locMod) => {
        // On PC / desktop, reuse the user's saved calibrated pin unless they explicitly asked for fresh GPS
        if (!ignoreSavedPin) {
          const savedPin = locMod.loadSavedCalibratedPin();
          if (savedPin) {
            applyLocationFix(savedPin, true);
            return;
          }
        } else {
          locMod.clearSavedCalibratedPin();
          locationFixRef.current = null;
        }

        if (typeof navigator === "undefined" || !navigator.geolocation) {
          setLocationMode("error");
          setLocationError("Geolocation is not supported in this browser.");
          return;
        }

        setLocationMode("acquiring");
        let hasInitialFly = false;

        const watchId = navigator.geolocation.watchPosition(
          (position) => {
            const { longitude: lng, latitude: lat, accuracy, heading, speed } = position.coords;

            if (!locMod.isWithinPhilippinesBounds(lng, lat)) {
              navigator.geolocation.clearWatch(watchId);
              if (geoWatchIdRef.current === watchId) {
                geoWatchIdRef.current = null;
              }
              setLocationFix(null);
              setLocationBarangay(null);
              setMapUserLocationData(null);
              setLocationMode("error");
              setLocationError("Your GPS location is outside the Philippine archipelago bounds.");
              return;
            }

            const rawFix: TrackedLocationFix = {
              lng,
              lat,
              accuracyMeters: Number.isFinite(accuracy) ? accuracy : 25,
              heading: heading !== null && Number.isFinite(heading) ? heading : null,
              speedMps: speed !== null && Number.isFinite(speed) ? speed : null,
              timestamp: position.timestamp,
              source: "gps",
            };

            const smoothedFix = locMod.filterAndSmoothLocationFix(locationFixRef.current, rawFix);
            const shouldFly = !hasInitialFly;
            hasInitialFly = true;
            applyLocationFix(smoothedFix, shouldFly);
          },
          (err) => {
            if (geoWatchIdRef.current === watchId) {
              navigator.geolocation.clearWatch(watchId);
              geoWatchIdRef.current = null;
            }
            setLocationMode("error");
            setLocationError(locMod.formatGeolocationError(err.code));
          },
          {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 20000,
          }
        );

        geoWatchIdRef.current = watchId;
      });
    },
    [applyLocationFix, setMapUserLocationData]
  );

  const setCalibratedLocationAt = useCallback(
    (lng: number, lat: number) => {
      void loadLocationTracker().then((locMod) => {
        if (!locMod.isWithinPhilippinesBounds(lng, lat)) return;
        if (geoWatchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
          navigator.geolocation.clearWatch(geoWatchIdRef.current);
          geoWatchIdRef.current = null;
        }
        locMod.saveCalibratedPin(lng, lat);
        setCalibratingLocation(false);
        const calibratedFix: TrackedLocationFix = {
          lng,
          lat,
          accuracyMeters: 8,
          heading: null,
          speedMps: null,
          timestamp: Date.now(),
          source: "manual",
        };
        applyLocationFix(calibratedFix, true);
      });
    },
    [applyLocationFix]
  );

  const handleToggleLocationTracker = useCallback(() => {
    if (locationMode === "off" || locationMode === "error") {
      startLocationTracking(false);
      return;
    }
    if (locationMode === "locating" && locationFix) {
      setLocationMode("following");
      const targetZoom = locationModCache
        ? locationModCache.getZoomForLocationAccuracy(
            locationFix.accuracyMeters,
            locationFix.source
          )
        : 15;
      mapRef.current?.flyTo({
        center: [locationFix.lng, locationFix.lat],
        zoom: Math.max(mapRef.current.getZoom(), targetZoom),
        duration: 900,
      });
      return;
    }
    stopLocationTracking();
  }, [locationFix, locationMode, startLocationTracking, stopLocationTracking]);

  const handleRecenterLocation = useCallback(() => {
    if (locationMode === "error" || !locationFix) {
      startLocationTracking(false);
      return;
    }
    setLocationMode("following");
    const targetZoom = locationModCache
      ? locationModCache.getZoomForLocationAccuracy(
          locationFix.accuracyMeters,
          locationFix.source
        )
      : 15;
    mapRef.current?.flyTo({
      center: [locationFix.lng, locationFix.lat],
      zoom: Math.max(mapRef.current.getZoom(), targetZoom),
      duration: 900,
    });
  }, [locationFix, locationMode, startLocationTracking]);

  const fitBoundaryOnMap = useCallback((boundary: ResolvedPlaceBoundary) => {
    const map = mapRef.current;
    if (!map) return;

    const canvas = map.getCanvas();
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const isCompact = w < 640;

    const padding = isCompact
      ? {
          top: Math.round(Math.min(110, h * 0.18)),
          right: 28,
          bottom: Math.round(Math.min(220, h * 0.36)),
          left: 28,
        }
      : {
          top: Math.round(Math.min(92, h * 0.14)),
          right: Math.round(Math.min(280, w * 0.24)),
          bottom: Math.round(Math.min(115, h * 0.18)),
          left: Math.round(Math.min(340, w * 0.28)),
        };

    const maxZoom =
      boundary.tier === "barangay"
        ? 15.6
        : boundary.tier === "city" || boundary.tier === "municipality"
        ? 13.6
        : boundary.tier === "region"
        ? 9.8
        : boundary.tier === "province" || boundary.tier === "island"
        ? 11.2
        : 14.0;

    map.fitBounds(boundary.bounds, {
      padding,
      maxZoom,
      pitch: Math.min(map.getPitch(), 48),
      duration: 1350,
    });
  }, []);

  const clearSubdivisionPanel = useCallback(() => {
    subdivisionAbortRef.current?.abort();
    subdivisionAbortRef.current = null;
    subdivisionOverlayAbortRef.current?.abort();
    subdivisionOverlayAbortRef.current = null;
    districtBarangaysAbortRef.current?.abort();
    districtBarangaysAbortRef.current = null;
    subdivisionPolygonsRef.current = new Map();
    setSubdivisionPanel(null);
    setSubdivisionColorMap({});
    setSubdivisionMapLoading(false);
    setMapSubdivisionOverlayData(EMPTY_OVERLAY);
  }, [setMapSubdivisionOverlayData]);

  const openSubdivisionsForBoundary = useCallback(
    async (boundary: ResolvedPlaceBoundary) => {
      if (
        boundary.tier !== "region" &&
        boundary.tier !== "province" &&
        boundary.tier !== "city" &&
        boundary.tier !== "municipality"
      ) {
        clearSubdivisionPanel();
        return;
      }

      subdivisionAbortRef.current?.abort();
      const controller = new AbortController();
      subdivisionAbortRef.current = controller;

      setSubdivisionPanel({
        parentBoundary: boundary,
        status: "loading",
        list: null,
        activeChildCode: null,
        activeChildName: null,
      });

      try {
        const { loadSubdivisionsForBoundary } = await loadPsgcBoundaries();
        if (controller.signal.aborted) return;
        const list = await loadSubdivisionsForBoundary(boundary, controller.signal);
        if (controller.signal.aborted) return;

        if (!list || list.items.length === 0) {
          setSubdivisionPanel(null);
          return;
        }

        setSubdivisionPanel({
          parentBoundary: boundary,
          status: "ready",
          list,
          activeChildCode: null,
          activeChildName: null,
        });
      } catch (err) {
        if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
        setSubdivisionPanel({
          parentBoundary: boundary,
          status: "error",
          list: null,
          activeChildCode: null,
          activeChildName: null,
          errorMessage: "Could not load subdivisions. Try again.",
        });
      }
    },
    [clearSubdivisionPanel]
  );

  const clearSelectedPlace = useCallback(() => {
    boundaryAbortRef.current?.abort();
    boundaryAbortRef.current = null;
    clearSubdivisionPanel();
    setSelectedPlace(null);
    setMapBoundaryData(null);
    setMapParentBoundaryData(null);
  }, [clearSubdivisionPanel, setMapBoundaryData, setMapParentBoundaryData]);

  const placePinMarker = useCallback((map: MapLibreMap, lng: number, lat: number) => {
    if (!maplibregl) return;
    searchMarkerRef.current?.remove();
    const markerEl = document.createElement("div");
    markerEl.className = "ph-survey-marker";
    searchMarkerRef.current = new maplibregl.Marker({
      element: markerEl,
      anchor: "center",
    })
      .setLngLat([lng, lat])
      .addTo(map);
  }, [maplibregl]);

  const revealBoundaryWithoutZoom = useCallback((boundary: ResolvedPlaceBoundary) => {
    const map = mapRef.current;
    if (!map) return;

    const currentBounds = map.getBounds();
    if (!currentBounds.contains(boundary.center)) {
      map.panTo(boundary.center, { duration: 480 });
    }
  }, []);

  const selectPlaceTarget = useCallback(
    async (
      target: ClickedPlaceTarget,
      options?: { autoFit?: boolean; parentContextBoundary?: ResolvedPlaceBoundary | null }
    ) => {
      const autoFit = options?.autoFit ?? true;
      const parentContextBoundary = options?.parentContextBoundary ?? null;
      boundaryAbortRef.current?.abort();
      const controller = new AbortController();
      boundaryAbortRef.current = controller;

      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      streetViewMarkerRef.current?.remove();
      streetViewMarkerRef.current = null;
      setStreetViewPoint(null);
      setMobileControlsOpen(false);
      setActiveLabel(`${target.name} • ${formatPlaceTierLabel(target.tier)}`);
      setSelectedPlace({
        target,
        status: "loading",
        boundary: null,
      });
      setMapBoundaryData(null);
      setMapParentBoundaryData(parentContextBoundary);
      replaceUrlLocationState({
        kind: "place",
        name: target.name,
        tier: target.tier,
        lat: target.lat,
        lng: target.lng,
        osmType: target.osmType,
        osmId: target.osmId,
      });

      try {
        const { resolvePlaceBoundary } = await loadPlaceBoundaries();
        if (controller.signal.aborted) return;
        const resolved = await resolvePlaceBoundary(target, controller.signal);
        if (controller.signal.aborted) return;

        if (!resolved) {
          // If the clicked place (e.g., a neighborhood or sitio covered by a barangay)
          // has no official region boundary of its own, pin the spot without popping up
          // an enclosing barangay or error card.
          clearSubdivisionPanel();
          setSelectedPlace(null);
          setMapBoundaryData(null);
          setMapParentBoundaryData(null);
          const map = mapRef.current;
          if (map) {
            placePinMarker(map, target.lng, target.lat);
            replaceUrlLocationState({
              kind: "coordinate",
              lat: target.lat,
              lng: target.lng,
              zoom: map.getZoom(),
              pitch: map.getPitch(),
              bearing: map.getBearing(),
              label: target.name,
            });
          }
          setActiveLabel(target.name);
          return;
        }

        setMapBoundaryData(resolved);
        setMapParentBoundaryData(
          parentContextBoundary && parentContextBoundary.id !== resolved.id
            ? parentContextBoundary
            : null
        );
        setSelectedPlace({
          target,
          status: "ready",
          boundary: resolved,
        });
        setActiveLabel(`${resolved.name} • ${resolved.subtitle}`);
        if (autoFit) {
          fitBoundaryOnMap(resolved);
        } else {
          revealBoundaryWithoutZoom(resolved);
        }
        replaceUrlLocationState({
          kind: "place",
          name: resolved.name,
          tier: resolved.tier,
          lat: resolved.center[1],
          lng: resolved.center[0],
          osmType:
            resolved.osmType === "node" ||
            resolved.osmType === "way" ||
            resolved.osmType === "relation"
              ? resolved.osmType
              : undefined,
          osmId: resolved.osmId,
        });
        void openSubdivisionsForBoundary(resolved);
      } catch (err) {
        if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
        clearSubdivisionPanel();
        setMapParentBoundaryData(null);
        setSelectedPlace({
          target,
          status: "error",
          boundary: null,
          errorMessage: "Could not fetch region boundary. Try again.",
        });
      }
    },
    [
      clearSubdivisionPanel,
      fitBoundaryOnMap,
      openSubdivisionsForBoundary,
      placePinMarker,
      revealBoundaryWithoutZoom,
      setMapBoundaryData,
      setMapParentBoundaryData,
    ]
  );

  const selectPlaceTargetRef = useRef(selectPlaceTarget);
  useEffect(() => {
    selectPlaceTargetRef.current = selectPlaceTarget;
  }, [selectPlaceTarget]);

  const handleSelectSubdivisionItemRef = useRef<
    (item: SubdivisionItem, list: SubdivisionListResult) => void
  >(() => {});
  const handleSelectDistrictRef = useRef<
    (group: DistrictSubdivisionGroup, list: SubdivisionListResult) => void
  >(() => {});

  const extractPlaceAtPoint = useCallback(
    (
      map: MapLibreMap,
      point: { x: number; y: number },
      fallbackLngLat: { lng: number; lat: number },
      hitRadius: number
    ): ClickedPlaceTarget | null => {
      if (!isLoadedRef.current || !clickablePlacesRef.current) return null;

      const mode = placeLabelsModeRef.current;
      const modeLayers: string[] =
        mode === "provinces"
          ? [LAYER_IDS.provincesOnlyLabels]
          : mode === "cities"
          ? [LAYER_IDS.officialCityLabels]
          : mode === "barangays"
          ? [LAYER_IDS.officialBarangayLabels]
          : mode === "all"
          ? [...CLICKABLE_PLACE_LAYER_IDS].filter(
              (id) =>
                id !== LAYER_IDS.officialBarangayLabels &&
                id !== LAYER_IDS.provincesOnlyLabels &&
                id !== LAYER_IDS.officialCityLabels
            )
          : [];
      const activeLayers = modeLayers.filter((id) => Boolean(map.getLayer(id)));
      if (activeLayers.length === 0) return null;

      // 1. Check the exact cursor pixel first so clicking a label or nearby map spot
      //    never gets hijacked by an adjacent barangay label's padded hit box.
      let features = map.queryRenderedFeatures([point.x, point.y], {
        layers: activeLayers,
      });

      // 2. Only fall back to a tight buffer if the exact pixel didn't intersect any glyph box.
      if (features.length === 0 && hitRadius > 0) {
        features = map.queryRenderedFeatures(
          [
            [point.x - hitRadius, point.y - hitRadius],
            [point.x + hitRadius, point.y + hitRadius],
          ],
          { layers: activeLayers }
        );
      }

      if (features.length === 0) return null;

      // Rank matching labels by screen-space closeness to the pointer/tap,
      // breaking near-ties by administrative specificity.
      const distSqToPoint = (feat: (typeof features)[number]): number => {
        if (feat.geometry.type !== "Point") return Infinity;
        const coords = feat.geometry.coordinates;
        if (
          !Array.isArray(coords) ||
          coords.length < 2 ||
          !Number.isFinite(coords[0]) ||
          !Number.isFinite(coords[1])
        ) {
          return Infinity;
        }
        const projected = map.project([coords[0], coords[1]]);
        const dx = projected.x - point.x;
        const dy = projected.y - point.y;
        return dx * dx + dy * dy;
      };

      const sorted = [...features].sort((a, b) => {
        const da = distSqToPoint(a);
        const db = distSqToPoint(b);
        if (Math.abs(da - db) > 64) {
          return da - db;
        }
        const ai = CLICKABLE_PLACE_LAYER_IDS.indexOf(
          a.layer.id as (typeof CLICKABLE_PLACE_LAYER_IDS)[number]
        );
        const bi = CLICKABLE_PLACE_LAYER_IDS.indexOf(
          b.layer.id as (typeof CLICKABLE_PLACE_LAYER_IDS)[number]
        );
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      });

      const top = sorted[0];
      const props = (top.properties ?? {}) as Record<string, unknown>;
      const rawName = String(props["name:en"] ?? props["name_en"] ?? props.name ?? "").trim();
      if (!rawName) return null;

      let lng = fallbackLngLat.lng;
      let lat = fallbackLngLat.lat;
      if (top.geometry.type === "Point") {
        const coords = top.geometry.coordinates;
        if (
          Array.isArray(coords) &&
          coords.length >= 2 &&
          Number.isFinite(coords[0]) &&
          Number.isFinite(coords[1])
        ) {
          lng = coords[0];
          lat = coords[1];
        }
      }

      const layerId = top.layer.id;
      const osmClass = String(props.class ?? "");
      let tier: PlaceTier;
      if (
        layerId === LAYER_IDS.placeLabelsProvince ||
        layerId === LAYER_IDS.provincesOnlyLabels
      ) {
        tier = props.tier === "region" ? "region" : "province";
      } else if (
        layerId === LAYER_IDS.officialBarangayLabels ||
        layerId === LAYER_IDS.placeLabelsBarangay
      ) {
        tier = "barangay";
      } else if (
        layerId === LAYER_IDS.placeLabelsCity ||
        layerId === LAYER_IDS.officialCityLabels
      ) {
        tier = "city";
      } else if (layerId === LAYER_IDS.placeLabelsTown) {
        tier = "municipality";
      } else if (layerId === LAYER_IDS.placeLabelsIsland) {
        tier = "island";
      } else {
        tier = mapOsmClassToTier(osmClass);
      }

      return {
        name: rawName,
        tier,
        osmClass: osmClass || tier,
        lng,
        lat,
        psgcCode:
          (layerId === LAYER_IDS.officialBarangayLabels ||
            layerId === LAYER_IDS.officialCityLabels) &&
          typeof props.code === "string"
            ? props.code
            : undefined,
        parentHint:
          typeof props.muniName === "string"
            ? props.muniName
            : typeof props.provName === "string"
            ? props.provName
            : typeof props.region === "string"
            ? props.region
            : undefined,
        searchQuery: typeof props.searchQuery === "string" ? props.searchQuery : undefined,
      };
    },
    []
  );

  const sampleCenterTelemetry = useCallback(
    (map: MapLibreMap) => {
      const center = map.getCenter();
      const elevationMeters = queryTrueElevationMeters(map, center);
      setCursor({
        lng: center.lng,
        lat: center.lat,
        elevationMeters,
        coast: computeCoastTelemetry(center.lng, center.lat),
        source: "center",
      });
    },
    [computeCoastTelemetry]
  );

  const refreshSpotElevations = useCallback(() => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;

    const source = map.getSource(SOURCE_IDS.spotElevations) as GeoJSONSource | undefined;
    if (!source) return;

    if (!showSpotBadgesRef.current || !showTerrainRef.current || map.getZoom() < 11) {
      source.setData(EMPTY_SPOT_COLLECTION);
      lastSpotCountRef.current = 0;
      setSpotBadgeCount(0);
      return;
    }

    const sampled = sampleViewportSpotElevations(map);
    source.setData(sampled);
    lastSpotCountRef.current = sampled.features.length;
    setSpotBadgeCount(sampled.features.length);
  }, []);

  const scheduleSpotSample = useCallback(
    (delayMs = 260) => {
      if (spotTimerRef.current !== null) {
        window.clearTimeout(spotTimerRef.current);
      }
      spotTimerRef.current = window.setTimeout(() => {
        spotTimerRef.current = null;
        refreshSpotElevations();
      }, delayMs);
    },
    [refreshSpotElevations]
  );

  const refreshOfficialBarangays = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current) return;

    const labelSource = map.getSource(SOURCE_IDS.officialBarangayLabels) as
      | GeoJSONSource
      | undefined;
    const borderSource = map.getSource(SOURCE_IDS.officialBarangayBorders) as
      | GeoJSONSource
      | undefined;
    if (!labelSource || !borderSource) return;

    if (!clickablePlacesRef.current || !barangaysOnlyRef.current || map.getZoom() < 10.5) {
      officialBarangayAbortRef.current?.abort();
      officialBarangayAbortRef.current = null;
      labelSource.setData(EMPTY_GEOJSON);
      borderSource.setData(EMPTY_GEOJSON);
      setOfficialBarangayCount(0);
      setOfficialBarangaysLoading(false);
      return;
    }

    officialBarangayAbortRef.current?.abort();
    const controller = new AbortController();
    officialBarangayAbortRef.current = controller;
    setOfficialBarangaysLoading(true);

    try {
      const { loadOfficialBarangaysInBounds } = await loadPsgcBoundaries();
      if (controller.signal.aborted || !isLoadedRef.current) return;
      const b = map.getBounds();
      const { labels, borders } = await loadOfficialBarangaysInBounds(
        {
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
        },
        controller.signal
      );
      if (controller.signal.aborted || !isLoadedRef.current) return;
      labelSource.setData(labels);
      borderSource.setData(borders);
      setOfficialBarangayCount(labels.features.length);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        // Keep existing labels on transient fetch failure
      }
    } finally {
      if (!controller.signal.aborted) {
        setOfficialBarangaysLoading(false);
      }
    }
  }, []);

  const scheduleOfficialBarangaysRefresh = useCallback(
    (delayMs = 200) => {
      if (officialBarangayTimerRef.current !== null) {
        window.clearTimeout(officialBarangayTimerRef.current);
      }
      officialBarangayTimerRef.current = window.setTimeout(() => {
        officialBarangayTimerRef.current = null;
        void refreshOfficialBarangays();
      }, delayMs);
    },
    [refreshOfficialBarangays]
  );

  // Initialize MapLibre GL JS instance cleanly with teardown
  useEffect(() => {
    if (!containerRef.current || !maplibregl) return;

    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    registerSmoothTerrariumProtocol(maplibregl);
    registerLazyContourProtocol(maplibregl);
    registerFloodOverlayProtocol(maplibregl);
    registerUrbanHeatProtocol(maplibregl);

    const initialAnalysis = parseUrlAnalysisState(window.location.search);
    setAnalysisMode(initialAnalysis.mode);
    setFloodSubMode(initialAnalysis.floodMode);
    setFloodDepthMeters(initialAnalysis.floodDepth);
    analysisModeRef.current = initialAnalysis.mode;
    analysisUrlHydratedRef.current = true;

    const initialFloodUrl = buildFloodOverlayTileUrl(
      initialAnalysis.floodMode,
      initialAnalysis.floodDepth
    );
    const initialHeatUrl = buildUrbanHeatTileUrl(
      DEFAULT_BASELINE_TEMP_C,
      DEFAULT_BASELINE_ELEV_M
    );
    lastFloodTileUrlRef.current = initialFloodUrl;
    lastHeatTileUrlRef.current = initialHeatUrl;

    const initialStyle = buildPhilippinesMapStyle({
      contourTileUrl: PH_CONTOUR_TILE_URL,
      basemap: "dark-topo",
      unit: "m",
      exaggeration: 1.5,
      showTerrain: true,
      showContours: true,
      showSpotBadges: true,
      showBuildings: true,
      showSubdivisionMap: showSubdivisionMapRef.current,
      clickablePlaces: true,
      barangaysOnly: false,
      analysisMode: initialAnalysis.mode,
      floodSubMode: initialAnalysis.floodMode,
      floodDepthMeters: initialAnalysis.floodDepth,
      overlayOpacity: 0.78,
    });

    const isNarrowMobile = window.innerWidth < 640;
    const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const initialUrlState = parseUrlLocationState(window.location.search);
    const matchedPreset =
      initialUrlState?.kind === "preset"
        ? getDestinationById(initialUrlState.presetId) ?? null
        : null;

    let initialCenter: [number, number] = PH_INITIAL_VIEW.center;
    let initialZoom = isNarrowMobile ? 5.0 : PH_INITIAL_VIEW.zoom;
    let initialPitch = PH_INITIAL_VIEW.pitch;
    let initialBearing = PH_INITIAL_VIEW.bearing;

    if (matchedPreset && initialUrlState?.kind === "preset") {
      setExaggeration(matchedPreset.exaggeration);
      initialCenter = matchedPreset.center;
      initialZoom =
        initialUrlState.zoom ??
        (isNarrowMobile ? Math.max(10.2, matchedPreset.zoom - 0.5) : matchedPreset.zoom);
      initialPitch = initialUrlState.pitch ?? matchedPreset.pitch;
      initialBearing = initialUrlState.bearing ?? matchedPreset.bearing;
    } else if (initialUrlState?.kind === "coordinate") {
      initialCenter = [initialUrlState.lng, initialUrlState.lat];
      initialZoom = initialUrlState.zoom ?? 13.4;
      initialPitch = initialUrlState.pitch ?? 54;
      initialBearing = initialUrlState.bearing ?? 0;
    } else if (initialUrlState?.kind === "place") {
      initialCenter = [initialUrlState.lng, initialUrlState.lat];
      initialZoom = initialUrlState.zoom ?? 10.5;
      initialPitch = 45;
      initialBearing = 0;
    }

    setViewportCenter(initialCenter);

    const overview = !initialUrlState || (initialUrlState.kind === "preset" && !matchedPreset);
    const options: MapLibre.MapOptions = {
      bounds: overview ? PH_ALL_PROVINCES_BOUNDS : undefined,
      fitBoundsOptions: { padding: overviewPadding(window.innerWidth, window.innerHeight) },
      container: containerRef.current,
      style: initialStyle,
      center: initialCenter,
      zoom: initialZoom,
      pitch: initialPitch,
      bearing: initialBearing,
      minZoom: PH_MIN_ZOOM,
      maxZoom: PH_MAX_ZOOM,
      maxBounds: PH_CAMERA_MAX_BOUNDS,
      maxPitch: 78,
      doubleClickZoom: false,
      touchPitch: true,
      touchZoomRotate: true,
      attributionControl: false,
      fadeDuration: 150,
      pixelRatio: Math.min(window.devicePixelRatio || 1, isNarrowMobile ? 1.75 : 2),
      canvasContextAttributes: {
        antialias: !isNarrowMobile,
      },
    };

    let map: MapLibreMap;
    try {
      map = new maplibregl.Map(options);
    } catch (error) {
      console.error("Map initialization failed", error);
      setRendererFailed(true);
      return;
    }
    mapRef.current = map;
    setCamera({ zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
    const revealMap = () => setShowOverview(false);
    map.once("movestart", revealMap);

    map.addControl(
      new maplibregl.NavigationControl({
        visualizePitch: true,
        showCompass: true,
        showZoom: true,
      }),
      "bottom-right"
    );
    map.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-left");

    const handleLoad = () => {
      if (isLoadedRef.current) return;
      revealMap();
      performance.mark("atlas:map-loaded");
      isLoadedRef.current = true;
      setReadyMap(map);

      if (!map.hasImage(SPOT_BADGE_IMAGE_ID)) {
        const badgeImage = createSpotBadgeImage();
        map.addImage(SPOT_BADGE_IMAGE_ID, badgeImage, {
          pixelRatio: 2,
          stretchX: [[16, 80]],
          stretchY: [[10, 28]],
          content: [12, 8, 84, 30],
        });
      }

      if (map.getZoom() >= 11) {
        scheduleSpotSample(300);
      }
      if (clickablePlacesRef.current && barangaysOnlyRef.current && map.getZoom() >= 10.5) {
        scheduleOfficialBarangaysRefresh(150);
      }
      if (isCoarsePointer) {
        sampleCenterTelemetry(map);
      }

      // Restore shared URL target (preset, place region, or pinned coordinate)
      if (matchedPreset) {
        setActiveLabel(`${matchedPreset.name} • ${matchedPreset.region}`);
      } else if (initialUrlState?.kind === "place") {
        void selectPlaceTargetRef.current({
          name: initialUrlState.name,
          tier: initialUrlState.tier,
          osmClass: initialUrlState.tier,
          lng: initialUrlState.lng,
          lat: initialUrlState.lat,
          osmType: initialUrlState.osmType,
          osmId: initialUrlState.osmId,
        });
      } else if (initialUrlState?.kind === "coordinate") {
        placePinMarker(map, initialUrlState.lng, initialUrlState.lat);
        if (initialUrlState.label) {
          setActiveLabel(initialUrlState.label);
        }
        const sharedElev = queryTrueElevationMeters(map, [
          initialUrlState.lng,
          initialUrlState.lat,
        ]);
        setCursor({
          lng: initialUrlState.lng,
          lat: initialUrlState.lat,
          elevationMeters: sharedElev,
          coast: computeCoastTelemetry(initialUrlState.lng, initialUrlState.lat),
          source: "tap",
        });
      }
    };

    let lastUiZoomBucket = getZoomUiBucket(map.getZoom());
    let lastUiTilted3D = initialPitch > 15;

    const handleMove = () => {
      const z = map.getZoom();
      const p = map.getPitch();
      const nextBucket = getZoomUiBucket(z);
      const nextTilted = p > 15;
      if (nextBucket !== lastUiZoomBucket || nextTilted !== lastUiTilted3D) {
        lastUiZoomBucket = nextBucket;
        lastUiTilted3D = nextTilted;
        setCamera({
          zoom: z,
          pitch: p,
          bearing: map.getBearing(),
        });
      }
    };

    const handleMoveEnd = () => {
      const center = map.getCenter();
      const z = map.getZoom();
      const p = map.getPitch();
      lastUiZoomBucket = getZoomUiBucket(z);
      lastUiTilted3D = p > 15;
      setViewportCenter([center.lng, center.lat]);
      setCamera({
        zoom: z,
        pitch: p,
        bearing: map.getBearing(),
      });
      scheduleSpotSample(250);
      if (clickablePlacesRef.current && barangaysOnlyRef.current) {
        scheduleOfficialBarangaysRefresh(220);
      }
      if (isCoarsePointer) {
        sampleCenterTelemetry(map);
      }
    };

    const handleIdle = () => {
      if (
        map.getZoom() >= 11 &&
        showTerrainRef.current &&
        showSpotBadgesRef.current &&
        lastSpotCountRef.current === 0
      ) {
        refreshSpotElevations();
      }
      if (isCoarsePointer) {
        sampleCenterTelemetry(map);
      }
    };

    let pendingMouseEvent: MapMouseEvent | null = null;
    let lastHoverQueryAt = 0;
    let lastHoverX = -999;
    let lastHoverY = -999;
    const handleMouseMove = (e: MapMouseEvent) => {
      if (surveying.current) return;
      pendingMouseEvent = e;
      if (mouseRafRef.current !== null) return;

      mouseRafRef.current = window.requestAnimationFrame(() => {
        mouseRafRef.current = null;
        if (!pendingMouseEvent || !mapRef.current) return;
        const { lng, lat } = pendingMouseEvent.lngLat;
        const elevationMeters = queryTrueElevationMeters(mapRef.current, { lng, lat });
        setCursor({
          lng,
          lat,
          elevationMeters,
          coast: computeCoastTelemetry(lng, lat),
          source: "cursor",
        });

        if (!streetViewModeRef.current && clickablePlacesRef.current) {
          const isInteracting =
            pendingMouseEvent.originalEvent.buttons !== 0 || mapRef.current.isMoving();
          if (isInteracting) {
            setMapCursor(mapRef.current, "");
            setHoveredPlace((prev) => (prev === null ? prev : null));
            return;
          }

          const now = performance.now();
          const dxHover = pendingMouseEvent.point.x - lastHoverX;
          const dyHover = pendingMouseEvent.point.y - lastHoverY;
          if (now - lastHoverQueryAt < 48 && dxHover * dxHover + dyHover * dyHover < 9) {
            return;
          }
          lastHoverQueryAt = now;
          lastHoverX = pendingMouseEvent.point.x;
          lastHoverY = pendingMouseEvent.point.y;

          if (
            showSubdivisionMapRef.current &&
            hasSubdivisionOverlayRef.current &&
            mapRef.current.getLayer(LAYER_IDS.subdivisionOverlayFill)
          ) {
            const subHits = mapRef.current.queryRenderedFeatures(
              [pendingMouseEvent.point.x, pendingMouseEvent.point.y],
              { layers: [LAYER_IDS.subdivisionOverlayFill] }
            );
            if (subHits.length > 0) {
              const p = (subHits[0].properties ?? {}) as Record<string, unknown>;
              const isDist = p.isDistrict === true || p.isDistrict === "true";
              const isSpecial = p.isSpecialArea === true || p.isSpecialArea === "true";
              const hoverName = String(
                isDist ? p.groupName ?? p.name ?? "" : p.name ?? ""
              ).trim();
              const subLguName = String(p.name ?? "").trim();
              const tier = (p.tier as PlaceTier) || "place";
              const rawPop = p.population;
              const rawGroupPop = p.groupPopulation;
              const itemPop =
                typeof rawPop === "number" && Number.isFinite(rawPop)
                  ? rawPop
                  : typeof rawPop === "string" && rawPop !== "" && Number.isFinite(Number(rawPop))
                  ? Number(rawPop)
                  : null;
              const groupPop =
                typeof rawGroupPop === "number" && Number.isFinite(rawGroupPop)
                  ? rawGroupPop
                  : typeof rawGroupPop === "string" &&
                    rawGroupPop !== "" &&
                    Number.isFinite(Number(rawGroupPop))
                  ? Number(rawGroupPop)
                  : null;
              const swatchColor = typeof p.color === "string" ? p.color : undefined;
              const parentLabel =
                typeof p.parentLabel === "string" && p.parentLabel.trim()
                  ? p.parentLabel.trim()
                  : undefined;

              if (hoverName) {
                setMapCursor(mapRef.current, isSpecial ? "" : "pointer");
                const actionHint = isSpecial
                  ? "Special non-barangay area"
                  : isDist
                  ? "Click to view barangays in district"
                  : `Click to view ${formatPlaceTierLabel(tier).toLowerCase()}`;
                const nextX = pendingMouseEvent.point.x;
                const nextY = pendingMouseEvent.point.y;
                const nextSubName =
                  isDist && subLguName && subLguName !== hoverName ? subLguName : undefined;
                setHoveredPlace((prev) =>
                  prev &&
                  prev.isSubdivisionHover &&
                  prev.name === hoverName &&
                  prev.subName === nextSubName &&
                  prev.screenX !== undefined &&
                  prev.screenY !== undefined &&
                  Math.abs(prev.screenX - nextX) < 4 &&
                  Math.abs(prev.screenY - nextY) < 4
                    ? prev
                    : {
                        name: hoverName,
                        tier,
                        actionHint,
                        population: isDist ? groupPop : itemPop,
                        parentLabel,
                        subName: nextSubName,
                        subPopulation: nextSubName ? itemPop : null,
                        swatchColor,
                        isSpecialArea: isSpecial,
                        isSubdivisionHover: true,
                        screenX: nextX,
                        screenY: nextY,
                      }
                );
                return;
              }
            }

            // Check unsubdivided backdrop (e.g. Mt. Apo Natural Park inside Davao City)
            if (mapRef.current.getLayer(LAYER_IDS.subdivisionParentBackdrop)) {
              const backdropHits = mapRef.current.queryRenderedFeatures(
                [pendingMouseEvent.point.x, pendingMouseEvent.point.y],
                { layers: [LAYER_IDS.subdivisionParentBackdrop] }
              );
              if (backdropHits.length > 0 && subdivisionPanelRef.current?.parentBoundary) {
                const parentName = subdivisionPanelRef.current.parentBoundary.name;
                setMapCursor(mapRef.current, "");
                const nextX = pendingMouseEvent.point.x;
                const nextY = pendingMouseEvent.point.y;
                const label = `${parentName} · Protected / Unsubdivided Area`;
                setHoveredPlace((prev) =>
                  prev &&
                  prev.isSubdivisionHover &&
                  prev.name === label &&
                  prev.screenX !== undefined &&
                  prev.screenY !== undefined &&
                  Math.abs(prev.screenX - nextX) < 4 &&
                  Math.abs(prev.screenY - nextY) < 4
                    ? prev
                    : {
                        name: label,
                        tier: "place",
                        actionHint: "Outside mapped barangay polygons",
                        swatchColor: "#d3d5d6",
                        isSpecialArea: true,
                        isSubdivisionHover: true,
                        screenX: nextX,
                        screenY: nextY,
                      }
                );
                return;
              }
            }
          }

          const hit = extractPlaceAtPoint(
            mapRef.current,
            pendingMouseEvent.point,
            pendingMouseEvent.lngLat,
            2
          );
          if (hit) {
            setMapCursor(mapRef.current, "pointer");
            setHoveredPlace((prev) =>
              prev && prev.name === hit.name && prev.tier === hit.tier && !prev.actionHint
                ? prev
                : { name: hit.name, tier: hit.tier }
            );
          } else {
            setMapCursor(mapRef.current, "");
            setHoveredPlace((prev) => (prev === null ? prev : null));
          }
        }
      });
    };

    // Tap anywhere to read exact elevation, drop a Street View pin,
    // or click a place/barangay/province label to highlight its full region
    const handleClick = (e: MapMouseEvent) => {
      if (surveying.current) return;
      setMobileControlsOpen(false);
      const { lng, lat } = e.lngLat;
      const elevationMeters = queryTrueElevationMeters(map, { lng, lat });
      setCursor({
        lng,
        lat,
        elevationMeters,
        coast: computeCoastTelemetry(lng, lat),
        source: "tap",
      });

      if (calibratingLocationRef.current) {
        setCalibratedLocationAt(lng, lat);
        return;
      }

      if (streetViewModeRef.current) {
        clearSelectedPlace();
        searchMarkerRef.current?.remove();
        searchMarkerRef.current = null;
        streetViewMarkerRef.current?.remove();
        const pinEl = document.createElement("div");
        pinEl.className = "ph-survey-marker";
        streetViewMarkerRef.current = new maplibregl.Marker({
          element: pinEl,
          anchor: "center",
        })
          .setLngLat([lng, lat])
          .addTo(map);

        setStreetViewPoint({
          lng,
          lat,
          elevationMeters,
          heading: map.getBearing(),
        });
        setActiveLabel(null);
        replaceUrlLocationState({
          kind: "coordinate",
          lat,
          lng,
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
        });
        setStreetViewMode(false);
        return;
      }

      if (
        showSubdivisionMapRef.current &&
        hasSubdivisionOverlayRef.current &&
        subdivisionPanelRef.current?.list &&
        map.getLayer(LAYER_IDS.subdivisionOverlayFill)
      ) {
        const subHits = map.queryRenderedFeatures([e.point.x, e.point.y], {
          layers: [LAYER_IDS.subdivisionOverlayFill],
        });
        if (subHits.length > 0) {
          const p = (subHits[0].properties ?? {}) as Record<string, unknown>;
          const list = subdivisionPanelRef.current.list;
          const isSpecial = p.isSpecialArea === true || p.isSpecialArea === "true";
          if (isSpecial) {
            return;
          }
          const isDist = p.isDistrict === true || p.isDistrict === "true";
          if (isDist) {
            const groupCode = String(p.groupCode ?? "");
            const group = list.districtGroups?.find((g) => g.id === groupCode);
            if (group) {
              handleSelectDistrictRef.current(group, list);
              return;
            }
          } else {
            const code = String(p.code ?? "");
            const item =
              subdivisionPanelRef.current?.districtBarangays?.find((b) => b.code === code) ??
              list.items.find((it) => it.code === code);
            if (item) {
              handleSelectSubdivisionItemRef.current(item, list);
              return;
            }
          }
        }
      }

      if (clickablePlacesRef.current) {
        const hitRadius = isCoarsePointer ? 7 : 3;
        const hit = extractPlaceAtPoint(map, e.point, e.lngLat, hitRadius);
        if (hit) {
          void selectPlaceTargetRef.current(hit);
          return;
        }
      }

      // Clicking any random coordinate pins it and updates the shareable URL
      clearSelectedPlace();
      placePinMarker(map, lng, lat);
      setActiveLabel(null);
      replaceUrlLocationState({
        kind: "coordinate",
        lat,
        lng,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      });
    };

    // Double-click anywhere to lock its elevation & sea-level / coast distance telemetry
    const handleDoubleClick = (e: MapMouseEvent) => {
      if (surveying.current) return;
      e.preventDefault();
      const { lng, lat } = e.lngLat;
      const elevationMeters = queryTrueElevationMeters(map, { lng, lat });
      const coast = computeCoastTelemetry(lng, lat);
      const hit = clickablePlacesRef.current
        ? extractPlaceAtPoint(map, e.point, e.lngLat, 3)
        : null;

      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      lockedMarkerRef.current?.remove();
      const lockEl = document.createElement("div");
      lockEl.className = "ph-lock-marker";
      lockEl.title = "Locked elevation & sea-level point · Click to unlock";
      lockEl.addEventListener("click", (evt) => {
        evt.stopPropagation();
        clearLockedTelemetry();
      });
      lockedMarkerRef.current = new maplibregl.Marker({
        element: lockEl,
        anchor: "center",
      })
        .setLngLat([lng, lat])
        .addTo(map);

      setLockedTelemetry({
        lng,
        lat,
        elevationMeters,
        coast,
        source: "locked",
        label: hit?.name,
      });
    };

    const handleMouseOut = () => {
      setHoveredPlace(null);
      if (!streetViewModeRef.current) {
        setMapCursor(mapRef.current, "");
      }
      if (!isCoarsePointer) {
        setCursor(null);
      }
    };

    const handleDragStart = () => {
      if (locationModeRef.current === "following") {
        setLocationMode("locating");
      }
    };

    // Remote sources can stay pending offline. The local shoreline only needs the style.
    const handleOfflineStyle = () => {
      if (!navigator.onLine) handleLoad();
    };
    map.on("style.load", handleOfflineStyle);
    map.on("load", handleLoad);
    map.on("move", handleMove);
    map.on("moveend", handleMoveEnd);
    map.on("idle", handleIdle);
    map.on("dragstart", handleDragStart);
    map.on("mousemove", handleMouseMove);
    map.on("click", handleClick);
    map.on("dblclick", handleDoubleClick);
    map.on("mouseout", handleMouseOut);

    return () => {
      isLoadedRef.current = false;
      if (spotTimerRef.current !== null) {
        window.clearTimeout(spotTimerRef.current);
        spotTimerRef.current = null;
      }
      if (officialBarangayTimerRef.current !== null) {
        window.clearTimeout(officialBarangayTimerRef.current);
        officialBarangayTimerRef.current = null;
      }
      officialBarangayAbortRef.current?.abort();
      officialBarangayAbortRef.current = null;
      if (geoWatchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
        geoWatchIdRef.current = null;
      }
      geoBarangayAbortRef.current?.abort();
      geoBarangayAbortRef.current = null;
      if (mouseRafRef.current !== null) {
        window.cancelAnimationFrame(mouseRafRef.current);
        mouseRafRef.current = null;
      }
      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      streetViewMarkerRef.current?.remove();
      streetViewMarkerRef.current = null;
      lockedMarkerRef.current?.remove();
      lockedMarkerRef.current = null;
      boundaryAbortRef.current?.abort();
      boundaryAbortRef.current = null;
      subdivisionAbortRef.current?.abort();
      subdivisionAbortRef.current = null;
      subdivisionOverlayAbortRef.current?.abort();
      subdivisionOverlayAbortRef.current = null;
      districtBarangaysAbortRef.current?.abort();
      districtBarangaysAbortRef.current = null;
      if (weatherTimerRef.current !== null) {
        window.clearTimeout(weatherTimerRef.current);
        weatherTimerRef.current = null;
      }
      weatherAbortRef.current?.abort();
      weatherAbortRef.current = null;
      demSampleAbortRef.current?.abort();
      demSampleAbortRef.current = null;
      if (floodTileTimerRef.current !== null) {
        window.clearTimeout(floodTileTimerRef.current);
        floodTileTimerRef.current = null;
      }

      map.off("movestart", revealMap);
      map.off("style.load", handleOfflineStyle);
      map.off("load", handleLoad);
      map.off("move", handleMove);
      map.off("moveend", handleMoveEnd);
      map.off("idle", handleIdle);
      map.off("dragstart", handleDragStart);
      map.off("mousemove", handleMouseMove);
      map.off("click", handleClick);
      map.off("mouseout", handleMouseOut);
      map.remove();
      mapRef.current = null;
    };
  }, [
    maplibregl,
    clearLockedTelemetry,
    setCalibratedLocationAt,
    clearSelectedPlace,
    computeCoastTelemetry,
    extractPlaceAtPoint,
    placePinMarker,
    refreshSpotElevations,
    sampleCenterTelemetry,
    scheduleOfficialBarangaysRefresh,
    scheduleSpotSample,
    setMapCursor,
  ]);

  // Skip redundant MapLibre style mutations on initial load (initialStyle already has default values)
  const syncedBasemapRef = useRef<BasemapId>("dark-topo");
  const syncedUnitRef = useRef<ElevationUnit>("m");
  const syncedTerrainRef = useRef<{ show: boolean; exag: number }>({ show: true, exag: 1.5 });
  const syncedContoursRef = useRef<boolean>(true);
  const syncedSpotBadgesRef = useRef<boolean>(true);
  const syncedBuildingsRef = useRef<boolean>(true);
  const syncedSubdivisionVisRef = useRef<{
    show: boolean;
    hasOverlay: boolean;
    hasChild: boolean;
    basemap: BasemapId;
  }>({ show: true, hasOverlay: false, hasChild: false, basemap: "dark-topo" });
  const syncedAnalysisVisRef = useRef<{ mode: AnalysisMode; opacity: number } | null>(null);
  const syncedPlaceModeRef = useRef<PlaceLabelsMode>("all");

  // Sync Basemap switcher without resetting terrain or camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (syncedBasemapRef.current === basemap) return;
    syncedBasemapRef.current = basemap;

    const isSatellite = basemap === "satellite";
    map.setLayoutProperty(
      LAYER_IDS.darkTopo,
      "visibility",
      isSatellite ? "none" : "visible"
    );
    map.setLayoutProperty(
      LAYER_IDS.esriSatellite,
      "visibility",
      isSatellite ? "visible" : "none"
    );
    map.setPaintProperty(
      LAYER_IDS.referenceLabels,
      "raster-opacity",
      isSatellite ? 0.58 : 0.72
    );
    map.setPaintProperty(
      LAYER_IDS.hillshade,
      "hillshade-exaggeration",
      isSatellite ? 0.34 : 0.78
    );
    map.setPaintProperty(
      LAYER_IDS.hillshade,
      "hillshade-highlight-color",
      isSatellite ? "#f5ebd6" : "#fff1cf"
    );
    map.setPaintProperty(
      LAYER_IDS.contoursMinor,
      "line-color",
      isSatellite ? "rgba(248, 236, 206, 0.38)" : "rgba(222, 198, 164, 0.24)"
    );
    map.setPaintProperty(
      LAYER_IDS.contoursMajor,
      "line-color",
      isSatellite ? "rgba(242, 198, 118, 0.88)" : "rgba(216, 154, 94, 0.76)"
    );
    map.setPaintProperty(
      LAYER_IDS.contourLabels,
      "text-color",
      isSatellite ? "#f7e6bd" : "#ead7b8"
    );
    map.setPaintProperty(
      LAYER_IDS.buildings3d,
      "fill-extrusion-color",
      getBuildingsColorExpression(basemap)
    );
    map.setPaintProperty(
      LAYER_IDS.buildings3d,
      "fill-extrusion-opacity",
      isSatellite ? 0.8 : 0.88
    );
    if (map.getLayer(LAYER_IDS.subdivisionParentBackdrop)) {
      map.setPaintProperty(
        LAYER_IDS.subdivisionParentBackdrop,
        "fill-opacity",
        isSatellite ? 0.62 : 0.78
      );
    }
    map.setPaintProperty(
      LAYER_IDS.subdivisionOverlayFill,
      "fill-opacity",
      isSatellite ? 0.72 : 0.88
    );
    map.setPaintProperty(
      LAYER_IDS.adminBoundariesSubtle,
      "line-color",
      isSatellite ? "rgba(243, 237, 225, 0.3)" : "rgba(237, 231, 219, 0.2)"
    );
    map.setPaintProperty(
      LAYER_IDS.officialBarangayBorders,
      "line-color",
      isSatellite ? "rgba(243, 229, 207, 0.42)" : "rgba(216, 154, 94, 0.34)"
    );
    map.setPaintProperty(
      LAYER_IDS.waterLabels,
      "text-color",
      isSatellite ? "rgba(255, 255, 255, 0.8)" : "rgba(164, 206, 219, 0.84)"
    );
    map.setPaintProperty(
      LAYER_IDS.roadLabels,
      "text-color",
      isSatellite ? "rgba(255, 255, 255, 0.92)" : "rgba(255, 255, 255, 0.86)"
    );
  }, [basemap, mapReady]);

  // Sync Unit Toggle (m <-> ft)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (syncedUnitRef.current === unit) return;
    syncedUnitRef.current = unit;

    map.setLayoutProperty(
      LAYER_IDS.contourLabels,
      "text-field",
      getContourLabelExpression(unit)
    );
    map.setLayoutProperty(
      LAYER_IDS.spotElevationBadges,
      "text-field",
      getSpotLabelExpression(unit)
    );
  }, [unit, mapReady]);

  // Sync 3D Terrain toggle & vertical exaggeration slider
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (
      syncedTerrainRef.current.show === showTerrain &&
      syncedTerrainRef.current.exag === exaggeration
    ) {
      return;
    }
    syncedTerrainRef.current = { show: showTerrain, exag: exaggeration };

    if (showTerrain) {
      map.setTerrain({
        source: SOURCE_IDS.terrainDem,
        exaggeration,
      });
      if (map.getZoom() >= 11 && showSpotBadgesRef.current) {
        scheduleSpotSample(220);
      }
    } else {
      map.setTerrain(null);
      const source = map.getSource(SOURCE_IDS.spotElevations) as GeoJSONSource | undefined;
      source?.setData(EMPTY_SPOT_COLLECTION);
      lastSpotCountRef.current = 0;
      setSpotBadgeCount(0);
    }
  }, [showTerrain, exaggeration, mapReady, scheduleSpotSample]);

  // Sync Contour Lines visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (syncedContoursRef.current === showContours) return;
    syncedContoursRef.current = showContours;

    const visibility = showContours ? "visible" : "none";
    map.setLayoutProperty(LAYER_IDS.contoursMinor, "visibility", visibility);
    map.setLayoutProperty(LAYER_IDS.contoursMajor, "visibility", visibility);
    map.setLayoutProperty(LAYER_IDS.contourLabels, "visibility", visibility);
  }, [showContours, mapReady]);

  // Sync Spot-Height Badges visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (syncedSpotBadgesRef.current === showSpotBadges) return;
    syncedSpotBadgesRef.current = showSpotBadges;

    map.setLayoutProperty(
      LAYER_IDS.spotElevationBadges,
      "visibility",
      showSpotBadges ? "visible" : "none"
    );
    if (showSpotBadges && map.getZoom() >= 11 && showTerrainRef.current) {
      scheduleSpotSample(120);
    }
  }, [showSpotBadges, mapReady, scheduleSpotSample]);

  // Sync 3D Buildings visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (syncedBuildingsRef.current === showBuildings) return;
    syncedBuildingsRef.current = showBuildings;

    map.setLayoutProperty(
      LAYER_IDS.buildings3d,
      "visibility",
      showBuildings ? "visible" : "none"
    );
  }, [showBuildings, mapReady]);

  // Sync Colored Subdivision Map layer visibility & parent coral fill suppression
  const hasActiveChild = Boolean(
    subdivisionPanel?.activeChildCode &&
      !(
        subdivisionPanel?.activeChildIsDistrict &&
        subdivisionPanel?.districtBarangaysStatus === "ready"
      )
  );
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const prev = syncedSubdivisionVisRef.current;
    if (
      prev.show === showSubdivisionMap &&
      prev.hasOverlay === hasSubdivisionOverlay &&
      prev.hasChild === hasActiveChild &&
      prev.basemap === basemap
    ) {
      return;
    }
    syncedSubdivisionVisRef.current = {
      show: showSubdivisionMap,
      hasOverlay: hasSubdivisionOverlay,
      hasChild: hasActiveChild,
      basemap,
    };

    const subVis = showSubdivisionMap ? "visible" : "none";
    for (const layerId of SUBDIVISION_OVERLAY_LAYER_IDS) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", subVis);
      }
    }

    const isSatellite = basemap === "satellite";
    const placeFillOpacity =
      showSubdivisionMap && hasSubdivisionOverlay
        ? hasActiveChild
          ? 0.12
          : 0
        : isSatellite
        ? 0.21
        : 0.17;
    if (map.getLayer(LAYER_IDS.selectedPlaceFill)) {
      map.setPaintProperty(LAYER_IDS.selectedPlaceFill, "fill-opacity", placeFillOpacity);
    }
  }, [showSubdivisionMap, hasSubdivisionOverlay, hasActiveChild, basemap, mapReady]);

  // Load & color child subdivision polygons (Cities/Towns, Barangays, Provinces, Districts, or Clicked District Barangays)
  const activeSubdivisionList =
    subdivisionPanel?.status === "ready" ? subdivisionPanel.list : null;
  const activeSubdivisionParentBoundary =
    subdivisionPanel?.status === "ready" ? subdivisionPanel.parentBoundary : null;
  const activeDistrictGroup =
    subdivisionPanel?.status === "ready" ? subdivisionPanel.activeDistrictGroup ?? null : null;
  const activeDistrictBoundary =
    subdivisionPanel?.status === "ready"
      ? subdivisionPanel.activeDistrictBoundary ?? null
      : null;
  const districtBarangaysStatus =
    subdivisionPanel?.status === "ready"
      ? subdivisionPanel.districtBarangaysStatus ?? "idle"
      : "idle";
  const districtBarangays =
    subdivisionPanel?.status === "ready"
      ? subdivisionPanel.districtBarangays ?? EMPTY_SUBDIVISION_ITEMS
      : EMPTY_SUBDIVISION_ITEMS;
  const districtSpecialAreas =
    subdivisionPanel?.status === "ready"
      ? subdivisionPanel.districtSpecialAreas ?? EMPTY_SUBDIVISION_ITEMS
      : EMPTY_SUBDIVISION_ITEMS;

  useEffect(() => {
    if (!mapReady) return;

    if (!activeSubdivisionList) {
      subdivisionOverlayAbortRef.current?.abort();
      subdivisionOverlayAbortRef.current = null;
      subdivisionPolygonsRef.current = new Map();
      setSubdivisionColorMap({});
      setSubdivisionMapLoading(false);
      setMapSubdivisionOverlayData(EMPTY_OVERLAY, null);
      return;
    }

    // When a specific District is drilled into, render all Barangays encompassing that District
    if (subdivisionViewMode === "districts" && activeDistrictGroup) {
      if (districtBarangaysStatus === "ready") {
        let cancelled = false;
        const applyOverlay = (mod: typeof import("@/lib/psgc-boundaries")) => {
          if (cancelled) return;
          const { overlay } = mod.buildDistrictBarangaysOverlay(
            activeDistrictGroup,
            districtBarangays,
            districtSpecialAreas
          );
          setSubdivisionColorMap(overlay.colorByGroupCode);
          setMapSubdivisionOverlayData(
            overlay,
            activeDistrictBoundary ?? activeSubdivisionParentBoundary
          );
          setSubdivisionMapLoading(false);
        };
        if (psgcModCache) {
          applyOverlay(psgcModCache);
        } else {
          void loadPsgcBoundaries().then(applyOverlay);
        }
        return () => {
          cancelled = true;
        };
      } else if (districtBarangaysStatus === "loading") {
        setSubdivisionMapLoading(true);
      }
      return;
    }

    subdivisionOverlayAbortRef.current?.abort();
    const controller = new AbortController();
    subdivisionOverlayAbortRef.current = controller;
    setSubdivisionMapLoading(true);

    void loadPsgcBoundaries()
      .then(({ loadSubdivisionMapOverlay }) =>
        loadSubdivisionMapOverlay(activeSubdivisionList, subdivisionViewMode, controller.signal)
      )
      .then(({ overlay, polygonsByItemCode }) => {
        if (controller.signal.aborted) return;
        subdivisionPolygonsRef.current = polygonsByItemCode;
        setSubdivisionColorMap(overlay.colorByGroupCode);
        setMapSubdivisionOverlayData(overlay, activeSubdivisionParentBoundary);
        setSubdivisionMapLoading(false);
      })
      .catch((err) => {
        if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
        setSubdivisionMapLoading(false);
        setSubdivisionColorMap({});
        setMapSubdivisionOverlayData(EMPTY_OVERLAY, null);
      });

    return () => {
      controller.abort();
    };
  }, [
    activeSubdivisionList,
    activeSubdivisionParentBoundary,
    activeDistrictGroup,
    activeDistrictBoundary,
    districtBarangaysStatus,
    districtBarangays,
    districtSpecialAreas,
    subdivisionViewMode,
    mapReady,
    setMapSubdivisionOverlayData,
  ]);

  // Sync mutually exclusive Environmental Analysis overlay visibility & opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (syncedAnalysisVisRef.current === null) {
      syncedAnalysisVisRef.current = { mode: analysisMode, opacity: overlayOpacity };
      return;
    }
    if (
      syncedAnalysisVisRef.current.mode === analysisMode &&
      syncedAnalysisVisRef.current.opacity === overlayOpacity
    ) {
      return;
    }
    syncedAnalysisVisRef.current = { mode: analysisMode, opacity: overlayOpacity };

    const clampedOpacity = Math.max(0.2, Math.min(1, overlayOpacity));
    const floodVis = analysisMode === "flood" ? "visible" : "none";
    const heatVis = analysisMode === "heat" ? "visible" : "none";

    if (map.getLayer(LAYER_IDS.floodOverlay)) {
      map.setLayoutProperty(LAYER_IDS.floodOverlay, "visibility", floodVis);
      map.setPaintProperty(LAYER_IDS.floodOverlay, "raster-opacity", clampedOpacity);
    }
    if (map.getLayer(LAYER_IDS.urbanHeatOverlay)) {
      map.setLayoutProperty(LAYER_IDS.urbanHeatOverlay, "visibility", heatVis);
      map.setPaintProperty(LAYER_IDS.urbanHeatOverlay, "raster-opacity", clampedOpacity);
    }
  }, [analysisMode, overlayOpacity, mapReady]);

  // Update Flood-Aware raster tiles cleanly from shared DEM cache when sub-mode or depth changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || analysisMode !== "flood") return;

    const nextUrl = buildFloodOverlayTileUrl(floodSubMode, floodDepthMeters);
    if (nextUrl === lastFloodTileUrlRef.current) return;

    if (floodTileTimerRef.current !== null) {
      window.clearTimeout(floodTileTimerRef.current);
    }
    floodTileTimerRef.current = window.setTimeout(() => {
      floodTileTimerRef.current = null;
      const activeMap = mapRef.current;
      if (!activeMap || !isLoadedRef.current) return;
      const source = activeMap.getSource(SOURCE_IDS.floodOverlay) as
        | RasterTileSource
        | undefined;
      if (source && typeof source.setTiles === "function") {
        lastFloodTileUrlRef.current = nextUrl;
        source.setTiles([nextUrl]);
      }
    }, 65);

    return () => {
      if (floodTileTimerRef.current !== null) {
        window.clearTimeout(floodTileTimerRef.current);
        floodTileTimerRef.current = null;
      }
    };
  }, [analysisMode, floodSubMode, floodDepthMeters, mapReady]);

  // Update Urban Heat raster tiles when live Open-Meteo baseline temperature changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || analysisMode !== "heat" || !weatherSnapshot) return;

    const nextUrl = buildUrbanHeatTileUrl(
      weatherSnapshot.temperatureC,
      weatherSnapshot.modelElevationMeters
    );
    if (nextUrl === lastHeatTileUrlRef.current) return;

    const source = map.getSource(SOURCE_IDS.urbanHeatOverlay) as
      | RasterTileSource
      | undefined;
    if (source && typeof source.setTiles === "function") {
      lastHeatTileUrlRef.current = nextUrl;
      source.setTiles([nextUrl]);
    }
  }, [analysisMode, weatherSnapshot, mapReady]);

  // Persist analysis mode & flood parameters into shareable URL
  useEffect(() => {
    if (!analysisUrlHydratedRef.current) return;
    replaceUrlAnalysisState({
      mode: analysisMode,
      floodMode: floodSubMode,
      floodDepth: floodDepthMeters,
    });
  }, [analysisMode, floodSubMode, floodDepthMeters]);

  // Resolve active environmental analysis target point:
  // locked point -> selected PSGC place centroid -> GPS fix -> viewport center
  const analysisTargetPoint = useMemo<[number, number]>(() => {
    if (lockedTelemetry) return [lockedTelemetry.lng, lockedTelemetry.lat];
    if (selectedPlace?.boundary) return selectedPlace.boundary.center;
    if (locationFix) return [locationFix.lng, locationFix.lat];
    return viewportCenter;
  }, [lockedTelemetry, selectedPlace, locationFix, viewportCenter]);

  const analysisTargetLng = analysisTargetPoint[0];
  const analysisTargetLat = analysisTargetPoint[1];

  // Fetch debounced Open-Meteo live weather & local DEM slope/depression when an analysis mode is active
  useEffect(() => {
    if (analysisMode === "off") {
      weatherAbortRef.current?.abort();
      weatherAbortRef.current = null;
      demSampleAbortRef.current?.abort();
      demSampleAbortRef.current = null;
      setWeatherLoading(false);
      return;
    }

    const immediateCached = weatherModCache
      ? weatherModCache.getCachedWeatherSnapshot(analysisTargetLat, analysisTargetLng)
      : null;
    if (immediateCached) {
      setWeatherSnapshot(immediateCached);
      setWeatherLoading(false);
    }

    if (weatherTimerRef.current !== null) {
      window.clearTimeout(weatherTimerRef.current);
    }

    weatherTimerRef.current = window.setTimeout(() => {
      weatherTimerRef.current = null;

      weatherAbortRef.current?.abort();
      const weatherController = new AbortController();
      weatherAbortRef.current = weatherController;

      if (!immediateCached) {
        setWeatherLoading(true);
      }

      void loadWeatherClient()
        .then(({ fetchOpenMeteoWeather }) =>
          fetchOpenMeteoWeather(
            analysisTargetLat,
            analysisTargetLng,
            weatherController.signal
          )
        )
        .then((snap) => {
          if (!weatherController.signal.aborted) {
            setWeatherSnapshot(snap);
            setWeatherLoading(false);
          }
        })
        .catch((err) => {
          if ((err as Error).name === "AbortError" || weatherController.signal.aborted) return;
          setWeatherLoading(false);
        });

      demSampleAbortRef.current?.abort();
      const demController = new AbortController();
      demSampleAbortRef.current = demController;

      void sampleDemMetricsAtLngLat(
        analysisTargetLng,
        analysisTargetLat,
        12,
        demController.signal
      )
        .then((metrics) => {
          if (!demController.signal.aborted && metrics) {
            setAnalysisDemMetrics(metrics);
          }
        })
        .catch((err) => {
          if ((err as Error).name === "AbortError" || demController.signal.aborted) return;
        });
    }, 240);

    return () => {
      if (weatherTimerRef.current !== null) {
        window.clearTimeout(weatherTimerRef.current);
        weatherTimerRef.current = null;
      }
    };
  }, [analysisMode, analysisTargetLat, analysisTargetLng]);

  const activeAnalysisElevationMeters = useMemo<number | null>(() => {
    if (lockedTelemetry?.elevationMeters !== null && lockedTelemetry?.elevationMeters !== undefined) {
      return lockedTelemetry.elevationMeters;
    }
    if (analysisDemMetrics && !analysisDemMetrics.isWater) {
      return analysisDemMetrics.elevationMeters;
    }
    if (cursor?.elevationMeters !== null && cursor?.elevationMeters !== undefined) {
      return cursor.elevationMeters;
    }
    return null;
  }, [lockedTelemetry, analysisDemMetrics, cursor]);

  const activeAnalysisCoast = useMemo(() => {
    if (lockedTelemetry?.coast) return lockedTelemetry.coast;
    return computeCoastTelemetry(analysisTargetLng, analysisTargetLat);
  }, [lockedTelemetry, computeCoastTelemetry, analysisTargetLng, analysisTargetLat]);

  const floodExposure = useMemo(() => {
    if (analysisMode !== "flood") return null;
    return assessFloodExposure({
      elevationMeters: activeAnalysisElevationMeters,
      slopePercent: analysisDemMetrics?.slopePercent ?? null,
      depressionMeters: analysisDemMetrics?.depressionMeters ?? null,
      coast: activeAnalysisCoast,
      weather: weatherSnapshot,
      floodSubMode,
      waterLevelMeters: floodDepthMeters,
    });
  }, [
    analysisMode,
    activeAnalysisElevationMeters,
    analysisDemMetrics,
    activeAnalysisCoast,
    weatherSnapshot,
    floodSubMode,
    floodDepthMeters,
  ]);

  const heatSummary = useMemo<HudHeatSummary | null>(() => {
    if (analysisMode !== "heat" || !weatherSnapshot) return null;
    const baseTempC = weatherSnapshot.temperatureC;
    const baseElevM = weatherSnapshot.modelElevationMeters;
    const targetElevM = activeAnalysisElevationMeters ?? baseElevM;
    const adjustedTempC = computeTerrainAdjustedTempC(baseTempC, baseElevM, targetElevM);
    const rh = weatherSnapshot.relativeHumidity;
    const heatIndexC = computeHeatIndexC(adjustedTempC, rh);
    return {
      adjustedTempC,
      heatIndexC,
      category: classifyPagasaHeatIndex(heatIndexC),
      relativeHumidity: rh,
      windSpeedKmh: weatherSnapshot.windSpeedKmh,
      uvIndex: weatherSnapshot.uvIndex,
      observedAt: weatherSnapshot.observedAt,
    };
  }, [analysisMode, weatherSnapshot, activeAnalysisElevationMeters]);

  // Sync Place Labels mode (All / Provinces Only / Cities Only / Barangays Only / Off)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (syncedPlaceModeRef.current === placeLabelsMode) return;
    syncedPlaceModeRef.current = placeLabelsMode;

    const vis = getPlaceLayerVisibility(placeLabelsMode);

    map.setLayoutProperty(LAYER_IDS.referenceLabels, "visibility", vis.referenceLabels);

    if (map.getLayer(LAYER_IDS.adminBoundariesSubtle)) {
      map.setLayoutProperty(LAYER_IDS.adminBoundariesSubtle, "visibility", vis.adminBoundaries);
    }
    for (const layerId of NON_BARANGAY_PLACE_LAYER_IDS) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", vis.allModeLayers);
      }
    }
    if (map.getLayer(LAYER_IDS.provincesOnlyLabels)) {
      map.setLayoutProperty(LAYER_IDS.provincesOnlyLabels, "visibility", vis.provincesOnly);
    }
    if (map.getLayer(LAYER_IDS.officialCityLabels)) {
      map.setLayoutProperty(LAYER_IDS.officialCityLabels, "visibility", vis.citiesOnly);
    }
    for (const layerId of OFFICIAL_BARANGAY_ONLY_LAYER_IDS) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", vis.barangaysOnly);
      }
    }

    if (placeLabelsMode === "provinces") {
      setHoveredPlace((prev) =>
        prev && prev.tier !== "province" && prev.tier !== "region" ? null : prev
      );
      scheduleOfficialBarangaysRefresh(0);
    } else if (placeLabelsMode === "cities") {
      setHoveredPlace((prev) => (prev && prev.tier !== "city" ? null : prev));
      scheduleOfficialBarangaysRefresh(0);

      let cancelled = false;
      setOfficialCitiesLoading(true);
      void loadPsgcBoundaries()
        .then(({ loadOfficialCityLabels }) => loadOfficialCityLabels())
        .then((collection) => {
          if (cancelled) return;
          const activeMap = mapRef.current;
          if (!activeMap || !isLoadedRef.current) return;
          const src = activeMap.getSource(SOURCE_IDS.officialCityLabels) as
            | GeoJSONSource
            | undefined;
          src?.setData(collection);
          setOfficialCityCount(collection.features.length);
        })
        .catch(() => {
          // Non-fatal: keep empty collection on network error
        })
        .finally(() => {
          if (!cancelled) setOfficialCitiesLoading(false);
        });

      return () => {
        cancelled = true;
      };
    } else if (placeLabelsMode === "barangays") {
      setHoveredPlace((prev) => (prev && prev.tier !== "barangay" ? null : prev));
      scheduleOfficialBarangaysRefresh(0);
    } else {
      scheduleOfficialBarangaysRefresh(0);
    }
  }, [
    placeLabelsMode,
    mapReady,
    clearSelectedPlace,
    scheduleOfficialBarangaysRefresh,
    setMapCursor,
  ]);

  // Escape key cancels active Street View mode, mobile drawer, or highlighted selection
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

      if (calibratingLocationRef.current) {
        setCalibratingLocation(false);
      } else if (streetViewModeRef.current) {
        setStreetViewMode(false);
      } else if (mobileControlsOpen) {
        setMobileControlsOpen(false);
      } else if (surveying.current) {
        closeSurvey();
      } else if (lockedTelemetry) {
        clearLockedTelemetry();
      } else if (selectedPlace) {
        clearSelectedPlace();
        setActiveLabel(null);
        replaceUrlLocationState(null);
      } else if (streetViewPoint) {
        streetViewMarkerRef.current?.remove();
        streetViewMarkerRef.current = null;
        setStreetViewPoint(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeSurvey, clearLockedTelemetry, clearSelectedPlace, lockedTelemetry, mobileControlsOpen, selectedPlace, streetViewPoint]);

  // Sync map when navigating back/forward through shared URLs
  useEffect(() => {
    const handlePopState = () => {
      const map = mapRef.current;
      if (!map || !isLoadedRef.current) return;

      const parsed = parseUrlLocationState(window.location.search);
      const parsedAnalysis = parseUrlAnalysisState(window.location.search);
      setAnalysisMode(parsedAnalysis.mode);
      setFloodSubMode(parsedAnalysis.floodMode);
      setFloodDepthMeters(parsedAnalysis.floodDepth);
      if (!parsed) {
        clearSelectedPlace();
        searchMarkerRef.current?.remove();
        searchMarkerRef.current = null;
        setActiveLabel(null);
        return;
      }

      if (parsed.kind === "preset") {
        const preset = getDestinationById(parsed.presetId);
        if (preset) {
          setExaggeration(preset.exaggeration);
          clearSelectedPlace();
          searchMarkerRef.current?.remove();
          searchMarkerRef.current = null;
          setActiveLabel(`${preset.name} • ${preset.region}`);
          map.flyTo({
            center: preset.center,
            zoom: parsed.zoom ?? preset.zoom,
            pitch: parsed.pitch ?? preset.pitch,
            bearing: parsed.bearing ?? preset.bearing,
            duration: 1200,
          });
        }
      } else if (parsed.kind === "place") {
        void selectPlaceTargetRef.current({
          name: parsed.name,
          tier: parsed.tier,
          osmClass: parsed.tier,
          lng: parsed.lng,
          lat: parsed.lat,
          osmType: parsed.osmType,
          osmId: parsed.osmId,
        });
      } else {
        clearSelectedPlace();
        placePinMarker(map, parsed.lng, parsed.lat);
        setActiveLabel(parsed.label ?? null);
        map.flyTo({
          center: [parsed.lng, parsed.lat],
          zoom: parsed.zoom ?? 13.4,
          pitch: parsed.pitch ?? 54,
          bearing: parsed.bearing ?? 0,
          duration: 1200,
        });
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [clearSelectedPlace, placePinMarker]);

  const clearSearchMarker = useCallback(() => {
    searchMarkerRef.current?.remove();
    searchMarkerRef.current = null;
  }, []);

  const clearStreetViewPoint = useCallback(() => {
    streetViewMarkerRef.current?.remove();
    streetViewMarkerRef.current = null;
    setStreetViewPoint(null);
  }, []);

  const handleFlyStreetLevel = useCallback((point: StreetViewPoint) => {
    const map = mapRef.current;
    if (!map) return;

    map.flyTo({
      center: [point.lng, point.lat],
      zoom: 17.3,
      pitch: 76,
      bearing: point.heading,
      duration: 1600,
    });
  }, []);

  const handleSelectSubdivisionItem = useCallback(
    (item: SubdivisionItem, list: SubdivisionListResult) => {
      const currentParentBoundary = subdivisionPanelRef.current?.parentBoundary ?? null;
      const activeDistBoundary = subdivisionPanelRef.current?.activeDistrictBoundary ?? null;
      const keepGreenParentBorder =
        item.tier === "barangay" || item.tier === "city" || item.tier === "municipality";

      // Barangay with pre-loaded official polygon: highlight instantaneously & keep enclosing district/city green border
      if (item.tier === "barangay" && item.geometry && psgcModCache) {
        const bgyBoundary = psgcModCache.buildBoundaryFromSubdivisionItem(item, list);
        if (bgyBoundary) {
          boundaryAbortRef.current?.abort();
          boundaryAbortRef.current = null;
          clearSearchMarker();
          setMapBoundaryData(bgyBoundary);
          const greenContext = activeDistBoundary ?? currentParentBoundary;
          setMapParentBoundaryData(
            greenContext && greenContext.id !== bgyBoundary.id ? greenContext : null
          );
          setSelectedPlace({
            target: {
              name: bgyBoundary.name,
              tier: "barangay",
              osmClass: "barangay",
              lng: bgyBoundary.center[0],
              lat: bgyBoundary.center[1],
            },
            status: "ready",
            boundary: bgyBoundary,
          });
          setSubdivisionPanel((prev) =>
            prev
              ? {
                  ...prev,
                  activeChildCode: item.code,
                  activeChildName: item.name,
                  activeChildIsDistrict: false,
                  activeChildPopulation: item.population ?? null,
                }
              : prev
          );
          setActiveLabel(`${bgyBoundary.name} • ${bgyBoundary.subtitle}`);
          revealBoundaryWithoutZoom(bgyBoundary);
          replaceUrlLocationState({
            kind: "place",
            name: bgyBoundary.name,
            tier: "barangay",
            lat: bgyBoundary.center[1],
            lng: bgyBoundary.center[0],
          });
          return;
        }
      }

      // Province / City / Municipality (or fallback Barangay): highlight it on map & fit camera when drilling into a new parent level
      void selectPlaceTarget(
        {
          name: item.name,
          tier: item.tier,
          osmClass: item.tier,
          lng: item.center[0],
          lat: item.center[1],
        },
        {
          autoFit: item.tier !== "barangay",
          parentContextBoundary: keepGreenParentBorder ? currentParentBoundary : null,
        }
      );
    },
    [
      clearSearchMarker,
      revealBoundaryWithoutZoom,
      selectPlaceTarget,
      setMapBoundaryData,
      setMapParentBoundaryData,
    ]
  );

  const handleSelectDistrict = useCallback(
    (group: DistrictSubdivisionGroup, list: SubdivisionListResult) => {
      const runWithMod = (psgcMod: typeof import("@/lib/psgc-boundaries")) => {
        const currentParentBoundary = subdivisionPanelRef.current?.parentBoundary ?? null;
        const distBoundary = psgcMod.buildDistrictHighlightBoundary(
          group,
          list,
          subdivisionPolygonsRef.current
        );
        if (!distBoundary) return;

        boundaryAbortRef.current?.abort();
        boundaryAbortRef.current = null;
        districtBarangaysAbortRef.current?.abort();
        const controller = new AbortController();
        districtBarangaysAbortRef.current = controller;

        clearSearchMarker();
        setMapBoundaryData(distBoundary);
        setMapParentBoundaryData(
          currentParentBoundary && currentParentBoundary.id !== distBoundary.id
            ? currentParentBoundary
            : null
        );
        setSelectedPlace({
          target: {
            name: distBoundary.name,
            tier: list.parentTier,
            osmClass: "district",
            lng: distBoundary.center[0],
            lat: distBoundary.center[1],
          },
          status: "ready",
          boundary: distBoundary,
        });
        setSubdivisionPanel((prev) =>
          prev
            ? {
                ...prev,
                activeChildCode: group.id,
                activeChildName: group.name,
                activeChildIsDistrict: true,
                activeChildPopulation: group.population ?? null,
                activeDistrictGroup: group,
                activeDistrictBoundary: distBoundary,
                districtBarangaysStatus: "loading",
                districtBarangays: EMPTY_SUBDIVISION_ITEMS,
                districtSpecialAreas: EMPTY_SUBDIVISION_ITEMS,
              }
            : prev
        );
        setActiveLabel(`${list.parentName} • ${group.name}`);
        fitBoundaryOnMap(distBoundary);

        void psgcMod
          .loadBarangaysForDistrict(group, list, controller.signal)
          .then(({ barangays, specialAreas }) => {
            if (controller.signal.aborted) return;
            setSubdivisionPanel((prev) =>
              prev && prev.activeDistrictGroup?.id === group.id
                ? {
                    ...prev,
                    districtBarangaysStatus: "ready",
                    districtBarangays: barangays,
                    districtSpecialAreas: specialAreas,
                  }
                : prev
            );
          })
          .catch((err) => {
            if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
            setSubdivisionPanel((prev) =>
              prev && prev.activeDistrictGroup?.id === group.id
                ? {
                    ...prev,
                    districtBarangaysStatus: "error",
                    districtBarangays: EMPTY_SUBDIVISION_ITEMS,
                    districtSpecialAreas: EMPTY_SUBDIVISION_ITEMS,
                  }
                : prev
            );
          });
      };

      if (psgcModCache) {
        runWithMod(psgcModCache);
      } else {
        void loadPsgcBoundaries().then(runWithMod);
      }
    },
    [clearSearchMarker, fitBoundaryOnMap, setMapBoundaryData, setMapParentBoundaryData]
  );

  const handleClearDistrict = useCallback(() => {
    districtBarangaysAbortRef.current?.abort();
    districtBarangaysAbortRef.current = null;
    const currentParent = subdivisionPanelRef.current?.parentBoundary ?? null;
    if (!currentParent) return;

    setMapBoundaryData(currentParent);
    setMapParentBoundaryData(null);
    setSelectedPlace({
      target: {
        name: currentParent.name,
        tier: currentParent.tier,
        osmClass: currentParent.tier,
        lng: currentParent.center[0],
        lat: currentParent.center[1],
      },
      status: "ready",
      boundary: currentParent,
    });
    setSubdivisionPanel((prev) =>
      prev
        ? {
            ...prev,
            activeChildCode: null,
            activeChildName: null,
            activeChildIsDistrict: false,
            activeChildPopulation: null,
            activeDistrictGroup: null,
            activeDistrictBoundary: null,
            districtBarangaysStatus: "idle",
            districtBarangays: EMPTY_SUBDIVISION_ITEMS,
            districtSpecialAreas: EMPTY_SUBDIVISION_ITEMS,
          }
        : prev
    );
    setActiveLabel(`${currentParent.name} • ${currentParent.subtitle}`);
    fitBoundaryOnMap(currentParent);
  }, [fitBoundaryOnMap, setMapBoundaryData, setMapParentBoundaryData]);

  const handleFocusDistrict = useCallback(() => {
    const panel = subdivisionPanelRef.current;
    if (!panel?.activeDistrictGroup || !panel.activeDistrictBoundary || !panel.list) return;
    const group = panel.activeDistrictGroup;
    const distBoundary = panel.activeDistrictBoundary;
    const currentParentBoundary = panel.parentBoundary;

    setMapBoundaryData(distBoundary);
    setMapParentBoundaryData(
      currentParentBoundary && currentParentBoundary.id !== distBoundary.id
        ? currentParentBoundary
        : null
    );
    setSelectedPlace({
      target: {
        name: distBoundary.name,
        tier: panel.list.parentTier,
        osmClass: "district",
        lng: distBoundary.center[0],
        lat: distBoundary.center[1],
      },
      status: "ready",
      boundary: distBoundary,
    });
    setSubdivisionPanel((prev) =>
      prev
        ? {
            ...prev,
            activeChildCode: group.id,
            activeChildName: group.name,
            activeChildIsDistrict: true,
            activeChildPopulation: group.population ?? null,
          }
        : prev
    );
    setActiveLabel(`${panel.list.parentName} • ${group.name}`);
    fitBoundaryOnMap(distBoundary);
  }, [fitBoundaryOnMap, setMapBoundaryData, setMapParentBoundaryData]);

  useEffect(() => {
    handleSelectSubdivisionItemRef.current = handleSelectSubdivisionItem;
  }, [handleSelectSubdivisionItem]);

  useEffect(() => {
    handleSelectDistrictRef.current = handleSelectDistrict;
  }, [handleSelectDistrict]);

  const handleChangeSubdivisionViewMode = useCallback(
    (nextMode: SubdivisionViewMode) => {
      districtBarangaysAbortRef.current?.abort();
      districtBarangaysAbortRef.current = null;
      setSubdivisionViewMode(nextMode);
      const currentParent = subdivisionPanelRef.current?.parentBoundary ?? null;
      if (
        currentParent &&
        (subdivisionPanelRef.current?.activeChildCode ||
          subdivisionPanelRef.current?.activeDistrictGroup)
      ) {
        setMapBoundaryData(currentParent);
        setMapParentBoundaryData(null);
        setSelectedPlace({
          target: {
            name: currentParent.name,
            tier: currentParent.tier,
            osmClass: currentParent.tier,
            lng: currentParent.center[0],
            lat: currentParent.center[1],
          },
          status: "ready",
          boundary: currentParent,
        });
        setSubdivisionPanel((prev) =>
          prev
            ? {
                ...prev,
                activeChildCode: null,
                activeChildName: null,
                activeChildIsDistrict: false,
                activeChildPopulation: null,
                activeDistrictGroup: null,
                activeDistrictBoundary: null,
                districtBarangaysStatus: "idle",
                districtBarangays: EMPTY_SUBDIVISION_ITEMS,
                districtSpecialAreas: EMPTY_SUBDIVISION_ITEMS,
              }
            : prev
        );
        setActiveLabel(`${currentParent.name} • ${currentParent.subtitle}`);
      }
    },
    [setMapBoundaryData, setMapParentBoundaryData]
  );

  const handleFocusSubdivisionParent = useCallback(
    (boundary: ResolvedPlaceBoundary) => {
      districtBarangaysAbortRef.current?.abort();
      districtBarangaysAbortRef.current = null;
      clearSearchMarker();
      setMapBoundaryData(boundary);
      setMapParentBoundaryData(null);
      setSelectedPlace({
        target: {
          name: boundary.name,
          tier: boundary.tier,
          osmClass: boundary.tier,
          lng: boundary.center[0],
          lat: boundary.center[1],
        },
        status: "ready",
        boundary,
      });
      setSubdivisionPanel((prev) =>
        prev
          ? {
              ...prev,
              activeChildCode: null,
              activeChildName: null,
              activeChildIsDistrict: false,
              activeChildPopulation: null,
              activeDistrictGroup: null,
              activeDistrictBoundary: null,
              districtBarangaysStatus: "idle",
              districtBarangays: EMPTY_SUBDIVISION_ITEMS,
              districtSpecialAreas: EMPTY_SUBDIVISION_ITEMS,
            }
          : prev
      );
      setActiveLabel(`${boundary.name} • ${boundary.subtitle}`);
      fitBoundaryOnMap(boundary);
      replaceUrlLocationState({
        kind: "place",
        name: boundary.name,
        tier: boundary.tier,
        lat: boundary.center[1],
        lng: boundary.center[0],
        osmType:
          boundary.osmType === "node" ||
          boundary.osmType === "way" ||
          boundary.osmType === "relation"
            ? boundary.osmType
            : undefined,
        osmId: boundary.osmId,
      });
    },
    [clearSearchMarker, fitBoundaryOnMap, setMapBoundaryData, setMapParentBoundaryData]
  );

  const handleSelectParentChip = useCallback(
    (chip: ParentRegionChip) => {
      void selectPlaceTarget({
        name: chip.name,
        tier: chip.tier,
        osmClass: chip.tier,
        lng: chip.lng,
        lat: chip.lat,
      });
    },
    [selectPlaceTarget]
  );

  const handleSelectSearchLocation = useCallback(
    async (result: NominatimResult) => {
      const map = mapRef.current;
      if (!map) return;

      clearSearchMarker();
      clearSelectedPlace();
      setMobileControlsOpen(false);
      setActiveLabel(`${result.primaryName} • ${result.secondaryName}`);

      const [placeMod, geocoderMod] = await Promise.all([
        loadPlaceBoundaries(),
        loadGeocoder(),
      ]);

      // 1. Instant region/geographical-zone highlight when inline polygon is already available
      const immediateBoundary = placeMod.buildBoundaryFromSearchResult(result);
      if (immediateBoundary) {
        const searchTarget: ClickedPlaceTarget = {
          name: immediateBoundary.name,
          tier: immediateBoundary.tier,
          osmClass: result.addressType || result.type || result.category,
          lng: immediateBoundary.center[0],
          lat: immediateBoundary.center[1],
          osmType: result.osmType,
          osmId: result.osmId,
        };
        setMapBoundaryData(immediateBoundary);
        setMapParentBoundaryData(null);
        setSelectedPlace({
          target: searchTarget,
          status: "ready",
          boundary: immediateBoundary,
        });
        setActiveLabel(`${immediateBoundary.name} • ${immediateBoundary.subtitle}`);
        fitBoundaryOnMap(immediateBoundary);
        replaceUrlLocationState({
          kind: "place",
          name: immediateBoundary.name,
          tier: immediateBoundary.tier,
          lat: immediateBoundary.center[1],
          lng: immediateBoundary.center[0],
          osmType:
            immediateBoundary.osmType === "node" ||
            immediateBoundary.osmType === "way" ||
            immediateBoundary.osmType === "relation"
              ? immediateBoundary.osmType
              : undefined,
          osmId: immediateBoundary.osmId,
        });
        void openSubdivisionsForBoundary(immediateBoundary);
        return;
      }

      // 2. Geographic zone returned as a point (e.g. a barangay node): resolve & highlight its boundary
      if (geocoderMod.isGeographicZoneResult(result)) {
        const tier = mapOsmClassToTier(result.addressType || result.type || result.category);
        const searchTarget: ClickedPlaceTarget = {
          name: result.primaryName,
          tier,
          osmClass: result.addressType || result.type || result.category,
          lng: result.lon,
          lat: result.lat,
          osmType: result.osmType,
          osmId: result.osmId,
        };

        const controller = new AbortController();
        boundaryAbortRef.current = controller;

        setSelectedPlace({
          target: searchTarget,
          status: "loading",
          boundary: null,
        });
        replaceUrlLocationState({
          kind: "place",
          name: searchTarget.name,
          tier: searchTarget.tier,
          lat: result.lat,
          lng: result.lon,
          osmType: result.osmType,
          osmId: result.osmId,
        });

        const cameraTarget = geocoderMod.getCameraForSearchResult(result);
        map.flyTo({
          center: cameraTarget.center,
          zoom: cameraTarget.zoom,
          pitch: Math.min(cameraTarget.pitch, 48),
          bearing: cameraTarget.bearing,
          duration: 1400,
        });

        void placeMod
          .resolveBoundaryForSearchResult(result, controller.signal)
          .then((resolved) => {
            if (controller.signal.aborted) return;
            if (!resolved) {
              setSelectedPlace(null);
              placePinMarker(map, result.lon, result.lat);
              return;
            }
            setMapBoundaryData(resolved);
            setMapParentBoundaryData(null);
            setSelectedPlace({
              target: searchTarget,
              status: "ready",
              boundary: resolved,
            });
            setActiveLabel(`${resolved.name} • ${resolved.subtitle}`);
            fitBoundaryOnMap(resolved);
            replaceUrlLocationState({
              kind: "place",
              name: resolved.name,
              tier: resolved.tier,
              lat: resolved.center[1],
              lng: resolved.center[0],
              osmType:
                resolved.osmType === "node" ||
                resolved.osmType === "way" ||
                resolved.osmType === "relation"
                  ? resolved.osmType
                  : undefined,
              osmId: resolved.osmId,
            });
            void openSubdivisionsForBoundary(resolved);
          })
          .catch((err) => {
            if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
            setSelectedPlace({
              target: searchTarget,
              status: "error",
              boundary: null,
              errorMessage: "Could not load region boundary. Try again.",
            });
          });
        return;
      }

      // 3. Default behavior for non-regions (peaks, volcanoes, POIs, shops, landmarks)
      const cameraTarget = geocoderMod.getCameraForSearchResult(result);
      placePinMarker(map, cameraTarget.center[0], cameraTarget.center[1]);
      replaceUrlLocationState({
        kind: "coordinate",
        lat: result.lat,
        lng: result.lon,
        zoom: cameraTarget.zoom,
        pitch: cameraTarget.pitch,
        bearing: cameraTarget.bearing,
        label: result.primaryName,
      });

      map.flyTo({
        center: cameraTarget.center,
        zoom: cameraTarget.zoom,
        pitch: cameraTarget.pitch,
        bearing: cameraTarget.bearing,
        duration: 1900,
      });
    },
    [
      clearSearchMarker,
      clearSelectedPlace,
      fitBoundaryOnMap,
      openSubdivisionsForBoundary,
      placePinMarker,
      setMapBoundaryData,
      setMapParentBoundaryData,
    ]
  );

  const handleSelectPreset = useCallback(
    (preset: TerrainPreset) => {
      closeSurvey();
      setExaggeration(getDestinationById(preset.id)?.exaggeration ?? 1.5);
      const map = mapRef.current;
      if (!map) return;
      clearSearchMarker();
      clearSelectedPlace();
      setActiveLabel(`${preset.name} • ${preset.region}`);
      setMobileControlsOpen(false);
      replaceUrlLocationState({
        kind: "preset",
        presetId: preset.id,
        lat: preset.center[1],
        lng: preset.center[0],
        zoom: preset.zoom,
        pitch: preset.pitch,
        bearing: preset.bearing,
      });
      map.flyTo({
        center: preset.center,
        zoom: preset.zoom,
        pitch: preset.pitch,
        bearing: preset.bearing,
        duration: 1100,
      });
    },
    [clearSearchMarker, clearSelectedPlace, closeSurvey]
  );

  const handleResetOverview = useCallback(() => {
    closeSurvey();
    clearLockedTelemetry();
    const map = mapRef.current;
    if (!map) return;
    clearSearchMarker();
    clearSelectedPlace();
    setActiveLabel(null);
    replaceUrlLocationState(null);
    map.fitBounds(PH_ALL_PROVINCES_BOUNDS, {
      padding: overviewPadding(window.innerWidth, window.innerHeight),
      pitch: 0,
      bearing: 0,
      duration: 900,
    });
  }, [clearSearchMarker, clearSelectedPlace, closeSurvey, clearLockedTelemetry]);

  const handleToggle3DTilt = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const isTilted = map.getPitch() > 15;
    if (isTilted) {
      map.easeTo({ pitch: 0, bearing: 0, duration: 650 });
    } else {
      if (!showTerrainRef.current) {
        setShowTerrain(true);
      }
      map.easeTo({ pitch: 55, duration: 650 });
    }
  }, []);

  const handleFitAllProvinces = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    setMobileControlsOpen(false);
    map.fitBounds(PH_ALL_PROVINCES_BOUNDS, {
      padding: overviewPadding(window.innerWidth, window.innerHeight),
      pitch: 0,
      bearing: 0,
      duration: 900,
    });
  }, []);

  const handleZoomToBarangays = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    setMobileControlsOpen(false);
    map.easeTo({
      zoom: Math.max(map.getZoom(), 12.2),
      duration: 900,
    });
  }, []);

  const handleChangePlaceLabelsMode = useCallback(
    (mode: PlaceLabelsMode) => {
      setPlaceLabelsMode(mode);
      if (mode === "provinces") {
        handleFitAllProvinces();
      }
    },
    [handleFitAllProvinces]
  );

  // Stable callbacks so memoized SearchBar, ControlsPanel, and ElevationHud skip re-renders on mousemove
  const handleToggleMobileControls = useCallback(
    () => setMobileControlsOpen((prev) => !prev),
    []
  );
  const handleCloseMobileControls = useCallback(() => setMobileControlsOpen(false), []);
  const handleToggleContours = useCallback(() => setShowContours((prev) => !prev), []);
  const handleToggleSpotBadges = useCallback(() => setShowSpotBadges((prev) => !prev), []);
  const handleToggleTerrain = useCallback(() => setShowTerrain((prev) => !prev), []);
  const handleToggleBuildings = useCallback(() => setShowBuildings((prev) => !prev), []);
  const handleToggleSubdivisionMap = useCallback(
    () => setShowSubdivisionMap((prev) => !prev),
    []
  );
  const handleToggleCoastDistance = useCallback(
    () => setShowCoastDistance((prev) => !prev),
    []
  );
  const handleToggleStreetViewMode = useCallback(() => {
    if (lockedTelemetry) {
      const map = mapRef.current;
      setMobileControlsOpen(false);
      setStreetViewMode(false);
      setStreetViewPoint({
        lng: lockedTelemetry.lng,
        lat: lockedTelemetry.lat,
        elevationMeters: lockedTelemetry.elevationMeters,
        heading: map ? map.getBearing() : 0,
      });
      if (map) {
        replaceUrlLocationState({
          kind: "coordinate",
          lat: lockedTelemetry.lat,
          lng: lockedTelemetry.lng,
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
          label: lockedTelemetry.label,
        });
      }
      return;
    }
    setStreetViewMode((prev) => {
      const next = !prev;
      if (next) setMobileControlsOpen(false);
      return next;
    });
  }, [lockedTelemetry]);

  const field = useMemo<FieldProps>(() => ({
    map: readyMap,
    title: activeLabel,
    unit,
    place: selectedPlace?.boundary ?? null,
    start(mode) {
      clearLockedTelemetry();
      setStreetViewMode(false);
      setCalibratingLocation(false);
      setHoveredPlace(null);
      surveying.current = true;
      setSurvey(mode);
    },
  }), [readyMap, activeLabel, unit, selectedPlace, clearLockedTelemetry]);

  const isTilted3D = camera.pitch > 15;

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#071c2b] select-none">
      {/* Full-bleed 3D WebGL Map Canvas */}
      <div
        ref={containerRef}
        className="h-full w-full touch-none"
        aria-label="Interactive 3D Elevation Map of the Philippines"
      />

      {showOverview && (
        <div className="atlas-overview" role="status">
          {rendererFailed ? (
            <div className="atlas-panel rounded-md p-4">
              The interactive map could not start. Check WebGL and your connection.
              <button className="block p-2 underline" onClick={() => window.location.reload()}>Retry</button>
            </div>
          ) : <span>Loading terrain…</span>}
        </div>
      )}

      {/* Floating Cartographic UI Overlay */}
      <div className="pointer-events-none fixed inset-0 z-10" inert={!maplibregl || rendererFailed}>
        {/* Left Rail: SearchBar (top) -> SubdivisionSidebar (middle, scrollable) -> HUD (bottom) */}
        <div className="pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 bottom-[calc(40px+env(safe-area-inset-bottom))] left-3 z-20 flex flex-col gap-2 sm:top-5 lg:top-0 sm:right-auto sm:bottom-10 sm:left-5 sm:w-[300px] min-[704px]:w-[320px] min-[800px]:w-[360px] lg:bottom-5">
          <div className="relative z-20 shrink-0 lg:w-[510px]">
            <SearchBar
              onExploreOpen={closeSurvey}
              onSelectLocation={handleSelectSearchLocation}
              onSelectPreset={handleSelectPreset}
              onResetOverview={handleResetOverview}
              unit={unit}
              showLabel={!subdivisionPanel}
              activeLabel={activeLabel}
              mobileControlsOpen={mobileControlsOpen}
              onToggleMobileControls={handleToggleMobileControls}
            />
            {offline && <p role="status" className="atlas-panel mt-1 rounded-md px-3 py-2 text-xs">Offline · Only saved terrain is available</p>}
          </div>

          {subdivisionPanel && !mobileControlsOpen && !survey && (
            <div className="atlas-places flex min-h-0 flex-1 flex-col">
              <SubdivisionSidebar
                panel={subdivisionPanel}
                activeBoundary={selectedPlace?.boundary ?? null}
                showSubdivisionMap={showSubdivisionMap}
                onToggleSubdivisionMap={() => setShowSubdivisionMap((prev) => !prev)}
                subdivisionViewMode={subdivisionViewMode}
                onChangeSubdivisionViewMode={handleChangeSubdivisionViewMode}
                subdivisionMapLoading={subdivisionMapLoading}
                colorByGroupCode={subdivisionColorMap}
                onSelectItem={handleSelectSubdivisionItem}
                onSelectDistrict={handleSelectDistrict}
                onClearDistrict={handleClearDistrict}
                onFocusDistrict={handleFocusDistrict}
                onSelectParent={handleSelectParentChip}
                onFocusParent={handleFocusSubdivisionParent}
                onFitBoundary={fitBoundaryOnMap}
                onRetry={(boundary) => void openSubdivisionsForBoundary(boundary)}
                onClose={() => {
                  clearSelectedPlace();
                  setActiveLabel(null);
                  replaceUrlLocationState(null);
                }}
                analysisMode={analysisMode}
                tempUnit={tempUnit}
                weather={weatherSnapshot}
                floodExposure={floodExposure}
                heatSummary={heatSummary}
              />
            </div>
          )}

          <div hidden={Boolean(survey)} className="mt-auto min-h-0 space-y-2 lg:w-[404px] overflow-y-auto overscroll-contain pr-[52px] sm:pr-0">
            {locationMode !== "off" && (
              <LocationTrackerCard
                mode={locationMode}
                fix={locationFix}
                unit={unit}
                currentBarangay={locationBarangay}
                errorMessage={locationError}
                calibrating={calibratingLocation}
                onToggleCalibrate={() => {
                  setStreetViewMode(false);
                  setMobileControlsOpen(false);
                  setCalibratingLocation((prev) => !prev);
                }}
                onRefreshGps={() => startLocationTracking(true)}
                onRecenter={handleRecenterLocation}
                onHighlightBarangay={(bgy) => {
                  clearSearchMarker();
                  setMapBoundaryData(bgy);
                  setMapParentBoundaryData(null);
                  setSelectedPlace({
                    target: {
                      name: bgy.name,
                      tier: "barangay",
                      osmClass: "barangay",
                      lng: bgy.center[0],
                      lat: bgy.center[1],
                      psgcCode: bgy.psgcCode,
                    },
                    status: "ready",
                    boundary: bgy,
                  });
                  setActiveLabel(`${bgy.name} • ${bgy.subtitle}`);
                  fitBoundaryOnMap(bgy);
                }}
                onStop={stopLocationTracking}
              />
            )}
            {selectedPlace && !subdivisionPanel && (
              <PlaceRegionCard
                selected={selectedPlace}
                onFitRegion={fitBoundaryOnMap}
                onSelectParent={handleSelectParentChip}
                onRetry={(target) => void selectPlaceTarget(target)}
                onClose={() => {
                  clearSelectedPlace();
                  setActiveLabel(null);
                  replaceUrlLocationState(null);
                }}
                analysisMode={analysisMode}
                tempUnit={tempUnit}
                weather={weatherSnapshot}
                weatherLoading={weatherLoading}
                floodExposure={floodExposure}
                heatSummary={heatSummary}
              />
            )}
            {streetViewPoint && (
              <StreetViewCard
                point={streetViewPoint}
                unit={unit}
                onFlyStreetLevel={handleFlyStreetLevel}
                onClose={clearStreetViewPoint}
              />
            )}
            <ElevationHud
              cursor={lockedTelemetry ?? cursor}
              zoom={camera.zoom}
              pitch={camera.pitch}
              bearing={camera.bearing}
              unit={unit}
              tempUnit={tempUnit}
              showTerrain={showTerrain}
              showCoastDistance={showCoastDistance}
              coastIndexReady={coastIndexReady}
              streetViewMode={streetViewMode}
              isLocked={Boolean(lockedTelemetry)}
              onUnlock={clearLockedTelemetry}
              analysisMode={analysisMode}
              weather={weatherSnapshot}
              weatherLoading={weatherLoading}
              floodExposure={floodExposure}
              heatSummary={heatSummary}
              onToggleStreetViewMode={handleToggleStreetViewMode}
            />
          </div>
        </div>

        {/* Bottom-Right Map Action Stack: Reset View, 3D/2D Tilt, Live GPS (above MapLibre zoom + attribution controls) */}
        <div className="atlas-actions pointer-events-auto fixed flex flex-col">
          <button
            type="button"
            onClick={handleResetOverview}
            aria-label="Reset view to full Philippines"
            title="Reset view to full Philippines"
            className="flex items-center justify-center text-[#cfc8ba] transition-colors hover:bg-[#ede7db]/10 hover:text-[#f3ede1]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleToggle3DTilt}
            aria-label={isTilted3D ? "Switch to flat 2D top-down view" : "Switch to tilted 3D relief view"}
            title={isTilted3D ? "Switch to flat 2D view" : "Tilt into 3D relief view"}
            className={`flex items-center justify-center font-mono text-[12px] font-semibold tracking-[0.02em] transition-colors sm:text-[12px] ${
              isTilted3D
                ? "border-[#d4955a]/70 text-[#d4955a] hover:bg-[#d4955a]/15"
                : "text-[#cfc8ba] hover:bg-[#ede7db]/10 hover:text-[#f3ede1]"
            }`}
          >
            {isTilted3D ? "2D" : "3D"}
          </button>

          <button
            type="button"
            onClick={handleToggleLocationTracker}
            aria-label={
              locationMode === "off"
                ? "Track my GPS location"
                : locationMode === "locating"
                ? "Re-center on my GPS location"
                : "Stop GPS location tracking"
            }
            title={
              locationMode === "off"
                ? "Track my live GPS location"
                : locationMode === "locating"
                ? "Re-center & follow my GPS location"
                : locationMode === "following"
                ? "Following GPS · Click to stop"
                : "Retry GPS location"
            }
            className={`flex items-center justify-center transition-colors ${
              locationMode === "following"
                ? "border-[#3ba7d9] bg-[#3ba7d9]/25 text-[#bce7fa]"
                : locationMode === "locating"
                ? "border-[#3ba7d9]/60 text-[#7fd0f5]"
                : locationMode === "acquiring"
                ? "border-[#d4955a]/70 text-[#d4955a]"
                : locationMode === "error"
                ? "border-[#e08a7a]/60 text-[#e08a7a]"
                : "text-[#cfc8ba] hover:bg-[#ede7db]/10 hover:text-[#f3ede1]"
            }`}
          >
            {locationMode === "acquiring" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : locationMode === "following" ? (
              <Navigation className="h-4 w-4" />
            ) : (
              <LocateFixed className="h-4 w-4" />
            )}
          </button>
        </div>

        {survey && readyMap && <Survey key={survey} mode={survey} map={readyMap} unit={unit} onClose={closeSurvey} />}

        {/* Desktop toolbar and mobile sheet */}
        <div className="absolute inset-x-0 bottom-0 z-30 sm:inset-auto sm:top-5 sm:right-5 lg:top-0">
          <ControlsPanel
            field={field}
            basemap={basemap}
            onChangeBasemap={setBasemap}
            unit={unit}
            onChangeUnit={setUnit}
            exaggeration={exaggeration}
            onChangeExaggeration={setExaggeration}
            showContours={showContours}
            onToggleContours={handleToggleContours}
            showSpotBadges={showSpotBadges}
            onToggleSpotBadges={handleToggleSpotBadges}
            showTerrain={showTerrain}
            onToggleTerrain={handleToggleTerrain}
            showBuildings={showBuildings}
            onToggleBuildings={handleToggleBuildings}
            showSubdivisionMap={showSubdivisionMap}
            onToggleSubdivisionMap={handleToggleSubdivisionMap}
            placeLabelsMode={placeLabelsMode}
            onChangePlaceLabelsMode={handleChangePlaceLabelsMode}
            onFitAllProvinces={handleFitAllProvinces}
            onZoomToBarangays={handleZoomToBarangays}
            showCoastDistance={showCoastDistance}
            coastIndexReady={coastIndexReady}
            onToggleCoastDistance={handleToggleCoastDistance}
            zoom={camera.zoom}
            spotBadgeCount={spotBadgeCount}
            officialCityCount={officialCityCount}
            officialCitiesLoading={officialCitiesLoading}
            officialBarangayCount={officialBarangayCount}
            officialBarangaysLoading={officialBarangaysLoading}
            analysisMode={analysisMode}
            onChangeAnalysisMode={setAnalysisMode}
            floodSubMode={floodSubMode}
            onChangeFloodSubMode={setFloodSubMode}
            floodDepthMeters={floodDepthMeters}
            onChangeFloodDepthMeters={setFloodDepthMeters}
            overlayOpacity={overlayOpacity}
            onChangeOverlayOpacity={setOverlayOpacity}
            tempUnit={tempUnit}
            onChangeTempUnit={setTempUnit}
            mobileOpen={mobileControlsOpen}
            onCloseMobile={handleCloseMobileControls}
          />
        </div>

        {/* Calibration / Street View drop-mode prompt banner OR Barangays zoom-in hint OR hover place hint */}
        {calibratingLocation ? (
          <div className="pointer-events-auto absolute top-[calc(11rem+env(safe-area-inset-top))] left-1/2 w-max max-w-[94vw] -translate-x-1/2 2xl:top-16">
            <div className="atlas-panel flex items-center gap-3 rounded-[6px] border-[#d4955a]/60 px-3.5 py-1.5 text-[12px] text-[#f3ede1]">
              <span>Click your exact building or street to calibrate your location</span>
              <button
                type="button"
                onClick={() => setCalibratingLocation(false)}
                className="font-medium text-[#d4955a] underline-offset-2 hover:underline"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : streetViewMode ? (
          <div className="pointer-events-auto absolute top-[calc(11rem+env(safe-area-inset-top))] left-1/2 w-max max-w-[94vw] -translate-x-1/2 2xl:top-16">
            <div className="atlas-panel flex items-center gap-3 rounded-[3px] border-[#d4955a]/60 px-3 py-1.5 font-mono text-[11px] text-[#f3ede1]">
              <span>Tap any road or place for Street View</span>
              <button
                type="button"
                onClick={() => setStreetViewMode(false)}
                className="text-[#d4955a] underline-offset-2 hover:underline"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : placeLabelsMode === "barangays" && camera.zoom < 10.5 && !mobileControlsOpen ? (
          <div className="pointer-events-auto absolute top-[calc(11rem+env(safe-area-inset-top))] left-1/2 w-max max-w-[94vw] -translate-x-1/2 2xl:top-16">
            <div className="atlas-panel flex items-center gap-2.5 rounded-[3px] border-[#d4955a]/50 px-3 py-1.5 font-mono text-[10.5px] text-[#f3ede1]">
              <span>Zoom in to view official PSA barangays</span>
              <button
                type="button"
                onClick={handleZoomToBarangays}
                className="rounded-[2px] border border-[#d4955a]/60 bg-[#d4955a]/15 px-2 py-0.5 text-[10px] text-[#f3ede1] transition-colors hover:bg-[#d4955a]/25"
              >
                Zoom in
              </button>
            </div>
          </div>
        ) : hoveredPlace && hoveredPlace.isSubdivisionHover && hoveredPlace.screenX !== undefined && hoveredPlace.screenY !== undefined ? (
          <div
            className="pointer-events-none fixed top-0 left-0 z-30 hidden will-change-transform sm:block"
            style={{
              transform: `translate3d(${Math.min(
                Math.max(16, hoveredPlace.screenX + 16),
                typeof window !== "undefined" ? window.innerWidth - 270 : hoveredPlace.screenX + 16
              )}px, ${Math.min(
                Math.max(16, hoveredPlace.screenY - 12),
                typeof window !== "undefined" ? window.innerHeight - 110 : hoveredPlace.screenY - 12
              )}px, 0)`,
            }}
          >
            <div className="atlas-panel min-w-[196px] max-w-[264px] rounded-[4px] border-[#ede7db]/20 px-3 py-2 text-[#f3ede1] shadow-xl">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-[2px] border border-black/40"
                  style={{ backgroundColor: hoveredPlace.swatchColor ?? "#f26b55" }}
                  aria-hidden="true"
                />
                <span className="truncate text-[12.5px] font-semibold leading-tight">
                  {hoveredPlace.name}
                </span>
              </div>

              {hoveredPlace.parentLabel && (
                <div className="mt-0.5 truncate pl-[18px] text-[10.5px] text-[#9c968b]">
                  {hoveredPlace.parentLabel}
                </div>
              )}

              {typeof hoveredPlace.population === "number" && (
                <div className="mt-1.5 flex items-baseline justify-between gap-2 border-t border-[#ede7db]/10 pt-1.5 tabular-nums">
                  <span className="text-[12px] font-semibold text-[#d4955a]">
                    Pop. {formatPop(hoveredPlace.population)}
                  </span>
                  <span className="font-mono text-[9.5px] text-[#8c877c]">2024 PSA</span>
                </div>
              )}

              {hoveredPlace.subName && (
                <div className="mt-1 flex items-baseline justify-between gap-2 text-[11px] tabular-nums text-[#cfc8ba]">
                  <span className="truncate">{hoveredPlace.subName}</span>
                  {typeof hoveredPlace.subPopulation === "number" && (
                    <span className="shrink-0 font-medium text-[#ede7db]">
                      {formatPop(hoveredPlace.subPopulation)}
                    </span>
                  )}
                </div>
              )}

              {hoveredPlace.actionHint && (
                <div className="mt-1 font-mono text-[9.5px] text-[#8c877c]">
                  {hoveredPlace.actionHint}
                </div>
              )}
            </div>
          </div>
        ) : hoveredPlace ? (
          <div className="pointer-events-none absolute top-40 left-1/2 hidden -translate-x-1/2 sm:block 2xl:top-16">
            <div className="atlas-panel flex items-center gap-2 rounded-[3px] border-[#f26b55]/45 px-3 py-1.5 font-mono text-[10.5px] text-[#f3ede1]">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: getPlaceTierColor(hoveredPlace.tier) }}
                aria-hidden="true"
              />
              <span className="max-w-[220px] truncate font-medium">{hoveredPlace.name}</span>
              <span className="text-[#9c968b]">
                ·{" "}
                {hoveredPlace.actionHint ??
                  `Click to highlight ${formatPlaceTierLabel(hoveredPlace.tier).toLowerCase()}`}
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}

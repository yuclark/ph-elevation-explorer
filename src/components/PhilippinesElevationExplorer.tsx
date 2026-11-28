"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import mlcontour from "maplibre-contour";
import {
  PH_CONTOUR_THRESHOLDS,
  PH_INITIAL_VIEW,
  PH_MAX_BOUNDS,
  PH_MAX_ZOOM,
  PH_MIN_ZOOM,
  TERRARIUM_DEM_URL,
  type BasemapId,
  type ElevationUnit,
  type TerrainPreset,
} from "@/lib/ph-presets";
import { getCameraForSearchResult, type NominatimResult } from "@/lib/geocoder";
import {
  buildPhilippinesMapStyle,
  createSpotBadgeImage,
  getContourLabelExpression,
  getSpotLabelExpression,
  LAYER_IDS,
  SOURCE_IDS,
  SPOT_BADGE_IMAGE_ID,
} from "@/lib/map-style";
import {
  EMPTY_SPOT_COLLECTION,
  queryTrueElevationMeters,
  sampleViewportSpotElevations,
} from "@/lib/spot-elevation";
import { registerSmoothTerrariumProtocol } from "@/lib/smooth-terrarium";
import { SearchBar } from "./SearchBar";
import { ControlsPanel } from "./ControlsPanel";
import { ElevationHud, type CursorTelemetry } from "./ElevationHud";
import { QuickFlyBar } from "./QuickFlyBar";

let singletonDemSource: InstanceType<typeof mlcontour.DemSource> | null = null;

function getSharedDemSource() {
  if (!singletonDemSource) {
    singletonDemSource = new mlcontour.DemSource({
      url: TERRARIUM_DEM_URL,
      encoding: "terrarium",
      maxzoom: 12,
      worker: false,
      cacheSize: 120,
      timeoutMs: 12000,
    });
    singletonDemSource.setupMaplibre(maplibregl);
  }
  return singletonDemSource;
}

export function PhilippinesElevationExplorer() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const isLoadedRef = useRef(false);
  const searchMarkerRef = useRef<maplibregl.Marker | null>(null);
  const spotTimerRef = useRef<number | null>(null);
  const mouseRafRef = useRef<number | null>(null);
  const lastSpotCountRef = useRef<number>(0);

  const [basemap, setBasemap] = useState<BasemapId>("dark-topo");
  const [unit, setUnit] = useState<ElevationUnit>("m");
  const [exaggeration, setExaggeration] = useState<number>(1.5);
  const [showContours, setShowContours] = useState<boolean>(true);
  const [showSpotBadges, setShowSpotBadges] = useState<boolean>(true);
  const [showTerrain, setShowTerrain] = useState<boolean>(true);

  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [spotBadgeCount, setSpotBadgeCount] = useState<number>(0);
  const [mapReady, setMapReady] = useState<boolean>(false);

  const [camera, setCamera] = useState({
    zoom: PH_INITIAL_VIEW.zoom,
    pitch: PH_INITIAL_VIEW.pitch,
    bearing: PH_INITIAL_VIEW.bearing,
  });
  const [cursor, setCursor] = useState<CursorTelemetry | null>(null);

  // Refs to keep event listeners in sync with latest toggles without re-binding
  const showTerrainRef = useRef(showTerrain);
  const showSpotBadgesRef = useRef(showSpotBadges);
  useEffect(() => {
    showTerrainRef.current = showTerrain;
  }, [showTerrain]);
  useEffect(() => {
    showSpotBadgesRef.current = showSpotBadges;
  }, [showSpotBadges]);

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

  // Initialize MapLibre GL JS instance cleanly with teardown
  useEffect(() => {
    if (!containerRef.current) return;

    // Point MapLibre GL JS v6 to the standalone ESM worker served from /public
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    registerSmoothTerrariumProtocol(maplibregl);

    const demSource = getSharedDemSource();
    const contourTileUrl = demSource.contourProtocolUrl({
      thresholds: PH_CONTOUR_THRESHOLDS,
      contourLayer: "contours",
      elevationKey: "ele",
      levelKey: "level",
      overzoom: 1,
      buffer: 1,
      subsampleBelow: 100,
    });

    const initialStyle = buildPhilippinesMapStyle({
      contourTileUrl,
      basemap: "dark-topo",
      unit: "m",
      exaggeration: 1.5,
      showTerrain: true,
      showContours: true,
      showSpotBadges: true,
    });

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: initialStyle,
      center: PH_INITIAL_VIEW.center,
      zoom: PH_INITIAL_VIEW.zoom,
      pitch: PH_INITIAL_VIEW.pitch,
      bearing: PH_INITIAL_VIEW.bearing,
      minZoom: PH_MIN_ZOOM,
      maxZoom: PH_MAX_ZOOM,
      maxBounds: PH_MAX_BOUNDS,
      maxPitch: 78,
      attributionControl: false,
      canvasContextAttributes: {
        antialias: true,
      },
    });

    mapRef.current = map;

    map.addControl(
      new maplibregl.NavigationControl({
        visualizePitch: true,
        showCompass: true,
        showZoom: true,
      }),
      "bottom-right"
    );
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    const handleLoad = () => {
      isLoadedRef.current = true;
      setMapReady(true);

      // Register crisp 9-slice pill badge for spot-elevation symbols
      if (!map.hasImage(SPOT_BADGE_IMAGE_ID)) {
        const badgeImage = createSpotBadgeImage();
        map.addImage(SPOT_BADGE_IMAGE_ID, badgeImage, {
          pixelRatio: 2,
          stretchX: [[16, 80]],
          stretchY: [[10, 30]],
          content: [12, 8, 84, 32],
        });
      }

      if (map.getZoom() >= 11) {
        scheduleSpotSample(300);
      }
    };

    const handleMove = () => {
      setCamera({
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      });
    };

    const handleMoveEnd = () => {
      setCamera({
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      });
      scheduleSpotSample(250);
    };

    const handleIdle = () => {
      // Ensure spot-height badges populate once high-zoom Terrarium tiles finish streaming
      if (
        map.getZoom() >= 11 &&
        showTerrainRef.current &&
        showSpotBadgesRef.current &&
        lastSpotCountRef.current === 0
      ) {
        refreshSpotElevations();
      }
    };

    let pendingMouseEvent: MapMouseEvent | null = null;
    const handleMouseMove = (e: MapMouseEvent) => {
      pendingMouseEvent = e;
      if (mouseRafRef.current !== null) return;

      mouseRafRef.current = window.requestAnimationFrame(() => {
        mouseRafRef.current = null;
        if (!pendingMouseEvent || !mapRef.current) return;
        const { lng, lat } = pendingMouseEvent.lngLat;
        const elevationMeters = queryTrueElevationMeters(mapRef.current, { lng, lat });
        setCursor({ lng, lat, elevationMeters });
      });
    };

    const handleMouseOut = () => {
      setCursor(null);
    };

    map.on("load", handleLoad);
    map.on("move", handleMove);
    map.on("moveend", handleMoveEnd);
    map.on("idle", handleIdle);
    map.on("mousemove", handleMouseMove);
    map.on("mouseout", handleMouseOut);

    return () => {
      isLoadedRef.current = false;
      if (spotTimerRef.current !== null) {
        window.clearTimeout(spotTimerRef.current);
        spotTimerRef.current = null;
      }
      if (mouseRafRef.current !== null) {
        window.cancelAnimationFrame(mouseRafRef.current);
        mouseRafRef.current = null;
      }
      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;

      map.off("load", handleLoad);
      map.off("move", handleMove);
      map.off("moveend", handleMoveEnd);
      map.off("idle", handleIdle);
      map.off("mousemove", handleMouseMove);
      map.off("mouseout", handleMouseOut);
      map.remove();
      mapRef.current = null;
    };
  }, [refreshSpotElevations, scheduleSpotSample]);

  // Sync Basemap switcher without resetting terrain or camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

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

    // Tune hillshade & contour colors for optimal contrast on each basemap
    map.setPaintProperty(
      LAYER_IDS.hillshade,
      "hillshade-exaggeration",
      isSatellite ? 0.34 : 0.78
    );
    map.setPaintProperty(
      LAYER_IDS.hillshade,
      "hillshade-highlight-color",
      isSatellite ? "#f5ebd6" : "#dfd4be"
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
  }, [basemap, mapReady]);

  // Sync Unit Toggle (m <-> ft) across contour labels and spot-elevation badges
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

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

    const visibility = showContours ? "visible" : "none";
    map.setLayoutProperty(LAYER_IDS.contoursMinor, "visibility", visibility);
    map.setLayoutProperty(LAYER_IDS.contoursMajor, "visibility", visibility);
    map.setLayoutProperty(LAYER_IDS.contourLabels, "visibility", visibility);
  }, [showContours, mapReady]);

  // Sync Spot-Height Badges visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    map.setLayoutProperty(
      LAYER_IDS.spotElevationBadges,
      "visibility",
      showSpotBadges ? "visible" : "none"
    );
    if (showSpotBadges && map.getZoom() >= 11 && showTerrainRef.current) {
      scheduleSpotSample(120);
    }
  }, [showSpotBadges, mapReady, scheduleSpotSample]);

  const clearSearchMarker = useCallback(() => {
    searchMarkerRef.current?.remove();
    searchMarkerRef.current = null;
  }, []);

  const handleSelectPreset = useCallback(
    (preset: TerrainPreset) => {
      const map = mapRef.current;
      if (!map) return;

      clearSearchMarker();
      setActivePresetId(preset.id);
      setActiveLabel(`${preset.name} • ${preset.region}`);

      map.flyTo({
        center: preset.center,
        zoom: preset.zoom,
        pitch: preset.pitch,
        bearing: preset.bearing,
        duration: 2100,
        essential: true,
      });
    },
    [clearSearchMarker]
  );

  const handleResetOverview = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    clearSearchMarker();
    setActivePresetId(null);
    setActiveLabel(null);

    map.flyTo({
      center: PH_INITIAL_VIEW.center,
      zoom: PH_INITIAL_VIEW.zoom,
      pitch: PH_INITIAL_VIEW.pitch,
      bearing: PH_INITIAL_VIEW.bearing,
      duration: 1800,
      essential: true,
    });
  }, [clearSearchMarker]);

  const handleSelectSearchLocation = useCallback(
    (result: NominatimResult) => {
      const map = mapRef.current;
      if (!map) return;

      clearSearchMarker();
      setActivePresetId(null);
      setActiveLabel(`${result.primaryName} • ${result.secondaryName}`);

      const cameraTarget = getCameraForSearchResult(result);

      // Precision survey crosshair marker at searched location
      const markerEl = document.createElement("div");
      markerEl.className = "ph-survey-marker";
      searchMarkerRef.current = new maplibregl.Marker({
        element: markerEl,
        anchor: "center",
      })
        .setLngLat(cameraTarget.center)
        .addTo(map);

      map.flyTo({
        center: cameraTarget.center,
        zoom: cameraTarget.zoom,
        pitch: cameraTarget.pitch,
        bearing: cameraTarget.bearing,
        duration: 2000,
        essential: true,
      });
    },
    [clearSearchMarker]
  );

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#111110] select-none">
      {/* Full-bleed 3D WebGL Map Canvas */}
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="Interactive 3D Elevation Map of the Philippines"
      />

      {/* Floating Cartographic UI Overlay */}
      <div className="pointer-events-none fixed inset-0 z-10">
        {/* Top-Left: Atlas Masthead + Nominatim Search */}
        <div className="absolute top-4 left-4 right-4 sm:right-auto">
          <SearchBar
            onSelectLocation={handleSelectSearchLocation}
            activeLabel={activeLabel}
          />
        </div>

        {/* Top-Right: Single responsive Map & Relief Controls Panel */}
        <div className="absolute top-28 right-4 sm:top-4">
          <ControlsPanel
            basemap={basemap}
            onChangeBasemap={setBasemap}
            unit={unit}
            onChangeUnit={setUnit}
            exaggeration={exaggeration}
            onChangeExaggeration={setExaggeration}
            showContours={showContours}
            onToggleContours={() => setShowContours((prev) => !prev)}
            showSpotBadges={showSpotBadges}
            onToggleSpotBadges={() => setShowSpotBadges((prev) => !prev)}
            showTerrain={showTerrain}
            onToggleTerrain={() => setShowTerrain((prev) => !prev)}
            zoom={camera.zoom}
            spotBadgeCount={spotBadgeCount}
          />
        </div>

        {/* Bottom-Left (above Quick Fly rail): Survey Telemetry HUD */}
        <div className="absolute bottom-[74px] left-4 hidden sm:block">
          <ElevationHud
            cursor={cursor}
            zoom={camera.zoom}
            pitch={camera.pitch}
            bearing={camera.bearing}
            unit={unit}
            showTerrain={showTerrain}
          />
        </div>

        {/* Bottom-Center: Quick Fly Iconic Philippine Presets */}
        <div className="absolute inset-x-4 bottom-3.5">
          <QuickFlyBar
            activePresetId={activePresetId}
            unit={unit}
            onSelectPreset={handleSelectPreset}
            onResetOverview={handleResetOverview}
          />
        </div>
      </div>
    </main>
  );
}

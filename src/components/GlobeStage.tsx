import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import {
  BASEMAPS,
  HILLSHADE_LAYER_ID,
  TERRAIN_DEM_SOURCE,
  TERRAIN_SOURCE_ID,
  type BasemapId,
} from '../lib/basemaps';
import type {
  CameraPreset,
  ControlValues,
  MapViewDefinition,
  ProjectionMode,
  SelectedFeature,
  ViewHandle,
} from '../lib/view-types';

export interface CameraTelemetry {
  lng: number;
  lat: number;
  zoom: number;
  pitch: number;
}

interface GlobeStageProps {
  view: MapViewDefinition;
  basemap: BasemapId;
  projection: ProjectionMode;
  terrain: boolean;
  controls: ControlValues;
  flyToRequest: { camera: CameraPreset; nonce: number } | null;
  onSelectFeature: (feature: SelectedFeature | null) => void;
  onStatusChange: (status: string) => void;
  onCameraChange: (telemetry: CameraTelemetry) => void;
}

function applyAtmosphereAndProjection(
  map: maplibregl.Map,
  projection: ProjectionMode,
  basemap: BasemapId
) {
  try {
    map.setProjection({ type: projection });
  } catch {
    // Fallback if style is mid-transition
  }

  const isDark = BASEMAPS[basemap].theme === 'dark';
  try {
    if (projection === 'globe') {
      map.setSky({
        'sky-color': isDark ? '#060a14' : '#cbd5e1',
        'sky-horizon-blend': 0.55,
        'horizon-color': isDark ? '#152b4a' : '#e2e8f0',
        'horizon-fog-blend': 0.4,
        'fog-color': isDark ? '#0b1629' : '#f1f5f9',
        'fog-ground-blend': 0.12,
        'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.85, 5, 0.4, 8, 0],
      });
    } else {
      map.setSky({});
    }
  } catch {
    // Ignore if sky isn't supported during intermediate state
  }
}

function applyTerrain(map: maplibregl.Map, enabled: boolean) {
  if (!enabled) {
    try {
      map.setTerrain(null);
    } catch {
      // ignore
    }
    if (map.getLayer(HILLSHADE_LAYER_ID)) {
      map.removeLayer(HILLSHADE_LAYER_ID);
    }
    return;
  }

  if (!map.getSource(TERRAIN_SOURCE_ID)) {
    map.addSource(TERRAIN_SOURCE_ID, TERRAIN_DEM_SOURCE);
  }

  try {
    map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: 1.5 });
  } catch {
    // ignore
  }

  if (!map.getLayer(HILLSHADE_LAYER_ID)) {
    // Insert subtle hillshade below the first symbol/label layer if present
    const layers = map.getStyle()?.layers ?? [];
    const firstSymbol = layers.find((l: maplibregl.LayerSpecification) => l.type === 'symbol')?.id;
    map.addLayer(
      {
        id: HILLSHADE_LAYER_ID,
        type: 'hillshade',
        source: TERRAIN_SOURCE_ID,
        paint: {
          'hillshade-exaggeration': 0.35,
          'hillshade-shadow-color': '#020617',
          'hillshade-highlight-color': '#94a3b8',
          'hillshade-accent-color': '#1e293b',
        },
      },
      firstSymbol
    );
  }
}

export function GlobeStage({
  view,
  basemap,
  projection,
  terrain,
  controls,
  flyToRequest,
  onSelectFeature,
  onStatusChange,
  onCameraChange,
}: GlobeStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const handleRef = useRef<ViewHandle | null>(null);
  const basemapRef = useRef<BasemapId>(basemap);
  const mountedBasemapRef = useRef<BasemapId>(basemap);
  const [gpuError, setGpuError] = useState<string | null>(null);

  // Keep latest props in refs for style.load callbacks
  const latestRef = useRef({
    view,
    basemap,
    projection,
    terrain,
    controls,
    onSelectFeature,
    onStatusChange,
  });
  latestRef.current = {
    view,
    basemap,
    projection,
    terrain,
    controls,
    onSelectFeature,
    onStatusChange,
  };

  // Mount active view cleanly onto current style
  const mountActiveView = async (map: maplibregl.Map) => {
    if (handleRef.current) {
      try {
        handleRef.current.cleanup();
      } catch {
        // ignore cleanup errors after style reload
      }
      handleRef.current = null;
    }

    const { view: activeView, controls: activeControls, onSelectFeature: selectCb, onStatusChange: statusCb } =
      latestRef.current;

    const handle = await activeView.mount(map, activeControls, selectCb, statusCb);
    // Guard against race if view changed while async mount was in flight
    if (latestRef.current.view.id !== activeView.id) {
      handle.cleanup();
      return;
    }
    handleRef.current = handle;
  };

  // 1. Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current) return;

    const initialBasemap = latestRef.current.basemap;
    mountedBasemapRef.current = initialBasemap;
    basemapRef.current = initialBasemap;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: BASEMAPS[initialBasemap].style,
        center: latestRef.current.view.stage.camera.center,
        zoom: latestRef.current.view.stage.camera.zoom,
        pitch: latestRef.current.view.stage.camera.pitch ?? 0,
        bearing: latestRef.current.view.stage.camera.bearing ?? 0,
        maxPitch: 78,
        attributionControl: { compact: true },
      });
    } catch (err) {
      setGpuError(err instanceof Error ? err.message : 'WebGL2 is required to render the 3D globe.');
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

    const emitTelemetry = () => {
      const c = map.getCenter();
      onCameraChange({
        lng: c.lng,
        lat: c.lat,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
      });
    };

    map.on('move', emitTelemetry);

    map.on('style.load', () => {
      const cur = latestRef.current;
      applyAtmosphereAndProjection(map, cur.projection, cur.basemap);
      applyTerrain(map, cur.terrain);
      void mountActiveView(map);
      emitTelemetry();
    });

    mapRef.current = map;

    return () => {
      if (handleRef.current) {
        try {
          handleRef.current.cleanup();
        } catch {
          // ignore
        }
        handleRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Switch basemap (preserves camera & remounts active view on style.load)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mountedBasemapRef.current === basemap) return;
    mountedBasemapRef.current = basemap;
    basemapRef.current = basemap;
    if (handleRef.current) {
      try {
        handleRef.current.cleanup();
      } catch {
        // ignore
      }
      handleRef.current = null;
    }
    map.setStyle(BASEMAPS[basemap].style);
  }, [basemap]);

  // 3. Toggle projection live without reloading basemap
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    applyAtmosphereAndProjection(map, projection, basemap);
  }, [projection, basemap]);

  // 4. Toggle 3D Terrain live
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    applyTerrain(map, terrain);
  }, [terrain]);

  // 5. Switch active view (when basemap did NOT change)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    void mountActiveView(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.id]);

  // 6. Push control updates into active view at 60fps
  useEffect(() => {
    handleRef.current?.update?.(controls);
  }, [controls]);

  // 7. Smooth fly-to requests (view switch or bookmark click)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToRequest) return;
    const { camera } = flyToRequest;
    map.flyTo({
      center: camera.center,
      zoom: camera.zoom,
      pitch: camera.pitch ?? 0,
      bearing: camera.bearing ?? 0,
      duration: 1400,
      essential: true,
    });
  }, [flyToRequest]);

  if (gpuError) {
    return (
      <div className="globe-canvas" style={{ display: 'grid', placeItems: 'center', color: '#e2e8f0', padding: 32 }}>
        <div style={{ maxWidth: 440, textAlign: 'center' }}>
          <h2 style={{ marginBottom: 8 }}>WebGL2 Required</h2>
          <p style={{ opacity: 0.75, fontSize: 13 }}>{gpuError}</p>
        </div>
      </div>
    );
  }

  return <div ref={containerRef} className="globe-canvas" />;
}

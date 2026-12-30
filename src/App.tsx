import { viewSwitchUrl } from './lib/view-navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Globe,
  Layers,
  Map as MapIcon,
  Mountain,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react';
import { GlobeStage, type CameraTelemetry } from './components/GlobeStage';
import { BASEMAP_LIST, BASEMAPS, type BasemapId } from './lib/basemaps';
import { ALL_VIEWS, getViewById } from './lib/registry';
import {
  getDefaultControlValues,
  VIEW_CATEGORIES,
  type CameraPreset,
  type ControlValues,
  type ProjectionMode,
  type SelectedFeature,
  type ViewBookmark,
  type ViewCategory,
} from './lib/view-types';
import './styles.css';
import { Studio } from './studio/Studio';
import { layers } from './studio/project';

function getInitialViewId(): string {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('view');
  if (requested && ALL_VIEWS.some((v) => v.id === requested)) {
    return requested;
  }
  return ALL_VIEWS[0]?.id ?? '';
}

/** How long after a click on the map a filled inspector still counts as that click's answer. */
const CLICK_TO_INSPECTOR_MS = 3000;

export function App() {
  const initialView = getViewById(getInitialViewId());

  const [viewId, setViewId] = useState<string>(initialView.id);
  const [basemap, setBasemap] = useState<BasemapId>(initialView.stage.basemap);
  const [projection, setProjection] = useState<ProjectionMode>(initialView.stage.projection);
  const [terrain, setTerrain] = useState<boolean>(Boolean(initialView.stage.terrain));
  const [controls, setControls] = useState<ControlValues>(() => getDefaultControlValues(initialView));
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeature | null>(null);
  const [status, setStatus] = useState<string>('');
  const [studio, setStudio] = useState(false);
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [catalogOpen, setCatalogOpen] = useState(() => new URLSearchParams(location.search).get('catalog') === 'open');
  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.get('catalog') === 'open') {
      url.searchParams.delete('catalog');
      history.replaceState(history.state, '', url);
    }
  }, []);
  const [catalogQuery, setCatalogQuery] = useState<string>('');
  const [catalogCategory, setCatalogCategory] = useState<ViewCategory | 'all'>('all');
  const showFilm = (catalogCategory === 'all' || catalogCategory === 'society') &&
    'beneath kaifeng china and the rivers that shaped power yellow river yangtze flood documentary history'.includes(catalogQuery.trim().toLowerCase());
  const [flyToRequest, setFlyToRequest] = useState<{ camera: CameraPreset; nonce: number } | null>(null);
  const [telemetry, setTelemetry] = useState<CameraTelemetry>({
    lng: initialView.stage.camera.center[0],
    lat: initialView.stage.camera.center[1],
    zoom: initialView.stage.camera.zoom,
    pitch: initialView.stage.camera.pitch ?? 0,
  });

  const activeView = getViewById(viewId);
  const isLightTheme = BASEMAPS[basemap].theme === 'light';

  // The inspector sits under the legend, and under a long legend it opens below the
  // sidebar's lower edge. When a click on the map fills it, bring it into view. An
  // inspector that a view fills or rewrites by itself (auto-play showing the next year)
  // does not move the sidebar, so it stays where the visitor scrolled it.
  const featureBoxRef = useRef<HTMLElement | null>(null);
  const mapClickAtRef = useRef(-Infinity);
  const noteMapClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest('.maplibregl-canvas-container')) mapClickAtRef.current = performance.now();
  };
  useEffect(() => {
    if (!selectedFeature || performance.now() - mapClickAtRef.current > CLICK_TO_INSPECTOR_MS) return;
    mapClickAtRef.current = -Infinity; // one scroll for one click
    const calm = controls.pauseMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    featureBoxRef.current?.scrollIntoView({ block: activeView.ControlPanel ? 'start' : 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }, [selectedFeature, controls.pauseMotion, activeView.ControlPanel]);

  const handleSelectView = useCallback((nextId: string) => {
    const next = getViewById(nextId);
    window.history.replaceState(window.history.state, '', viewSwitchUrl(window.location.href, next.id));
    setViewId(next.id);
    setBasemap(next.stage.basemap);
    setProjection(next.stage.projection);
    setTerrain(Boolean(next.stage.terrain));
    setControls(getDefaultControlValues(next));
    setSelectedFeature(null);
    setCatalogOpen(false);
    setFlyToRequest({ camera: next.stage.camera, nonce: Date.now() });
  }, []);

  const handleStepView = useCallback(
    (delta: number) => {
      const idx = ALL_VIEWS.findIndex((v) => v.id === activeView.id);
      const nextIdx = (idx + delta + ALL_VIEWS.length) % ALL_VIEWS.length;
      handleSelectView(ALL_VIEWS[nextIdx].id);
    },
    [activeView.id, handleSelectView]
  );

  // Cmd+K / Ctrl+K opens searchable View Catalog; Escape closes it
  useEffect(() => {
    if (studio) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCatalogOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setCatalogOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studio]);

  const filteredCatalogViews = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return ALL_VIEWS.filter((v) => {
      if (catalogCategory !== 'all' && v.category !== catalogCategory) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.shortTitle.toLowerCase().includes(q) ||
        v.subtitle.toLowerCase().includes(q) ||
        v.tags.some((t) => t.toLowerCase().includes(q)) ||
        VIEW_CATEGORIES[v.category].label.toLowerCase().includes(q)
      );
    });
  }, [catalogCategory, catalogQuery]);

  const categoryEntries = useMemo(
    () =>
      (Object.entries(VIEW_CATEGORIES) as [ViewCategory, { label: string; order: number }][]).sort(
        (a, b) => a[1].order - b[1].order
      ),
    []
  );

  const handleFlyTo = useCallback((camera: CameraPreset) => {
    setFlyToRequest({ camera, nonce: Date.now() });
  }, []);

  const handleControlChange = (id: string, value: number | boolean | string) => {
    setControls((prev) => ({ ...prev, [id]: value }));
  };

  // Sets control values by id, for a bookmark and for a view moving its own controls.
  // When no value differs the state object is kept, so the view's `update` does not run.
  const applyControlValues = (wanted: ControlValues) => {
    setControls((prev) => {
      let next = prev;
      for (const ctrl of activeView.controls) {
        const value = wanted[ctrl.id];
        if (value === undefined || value === next[ctrl.id]) continue;
        if (next === prev) next = { ...prev };
        next[ctrl.id] = value;
      }
      return next;
    });
  };

  const handlePickBookmark = (bookmark: ViewBookmark) => {
    if (bookmark.controls) applyControlValues(bookmark.controls);
    handleFlyTo(bookmark.camera);
    if (activeView.ControlPanel) featureBoxRef.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <div data-view={viewId} className={`app-root ${isLightTheme ? 'theme-light' : 'theme-dark'}`} onClickCapture={noteMapClick}>
      <GlobeStage
        view={activeView}
        basemap={basemap}
        projection={projection}
        terrain={terrain}
        controls={controls}
        flyToRequest={flyToRequest}
        onSelectFeature={setSelectedFeature}
        onStatusChange={setStatus}
        onSetControls={applyControlValues}
        onCameraChange={setTelemetry}
      />

      {studio && <Studio view={viewId} close={() => setStudio(false)} />}

      {/* Top Floating Navigation & Stage Controls */}
      <header className="topbar">
        <div className="glass topbar-left">
          <button
            className="icon-btn"
            title={panelOpen ? 'Hide inspector panel' : 'Show inspector panel'}
            onClick={() => setPanelOpen((o) => !o)}
          >
            {panelOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
          <div className="brand">
            <span className="brand-pulse" />
            <span>map</span>
          </div>
          <div className="divider" />

          <div className="view-switcher">
            <button
              className="icon-btn"
              title="Previous view"
              onClick={() => handleStepView(-1)}
            >
              <ChevronLeft size={15} />
            </button>

            <button
              className="catalog-trigger"
              onClick={() => setCatalogOpen((o) => !o)}
              title="Browse all views (Cmd+K)"
            >
              <span className="trigger-cat">{VIEW_CATEGORIES[activeView.category].label}</span>
              <span className="trigger-title">{activeView.shortTitle}</span>
              <span className="pill-badge">{ALL_VIEWS.length} views · ⌘K</span>
              <ChevronDown size={14} />
            </button>

            <button
              className="icon-btn"
              title="Next view"
              onClick={() => handleStepView(1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <button className="stage-btn active studio-trigger" onClick={() => setStudio(true)}>Studio</button>
        </div>

        <div className="glass topbar-right">
          <label className="basemap-picker" title={BASEMAPS[basemap].description}>
            <Layers size={14} />
            <select
              value={basemap}
              onChange={(e) => setBasemap(e.target.value as BasemapId)}
              aria-label="Basemap style"
            >
              {BASEMAP_LIST.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>

          <div className="divider" />

          <button
            className={`stage-btn ${projection === 'globe' ? 'active' : ''}`}
            onClick={() => setProjection((p) => (p === 'globe' ? 'mercator' : 'globe'))}
            title="Switch between 3D Globe and flat Mercator projection"
          >
            {projection === 'globe' ? <Globe size={14} /> : <MapIcon size={14} />}
            <span>{projection === 'globe' ? '3D Globe' : 'Mercator'}</span>
          </button>

          <button
            className={`stage-btn ${terrain ? 'active' : ''}`}
            onClick={() => setTerrain((t) => !t)}
            title="Toggle 3D elevation terrain and hillshading"
          >
            <Mountain size={14} />
            <span>3D Terrain</span>
          </button>
        </div>
      </header>

      {/* Searchable View Catalog Modal */}
      {catalogOpen && (
        <div className="catalog-backdrop" onClick={() => setCatalogOpen(false)}>
          <div className="glass catalog-modal" onClick={(e) => e.stopPropagation()}>
            <div className="catalog-head">
              <div className="search-wrap">
                <Search size={15} />
                <input
                  autoFocus
                  type="text"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder={`Search ${ALL_VIEWS.length} views (coffee, cables, fires, empires, languages…)`}
                />
              </div>
              <button
                className="icon-btn"
                onClick={() => setCatalogOpen(false)}
                aria-label="Close view catalog"
              >
                <X size={16} />
              </button>
            </div>

            <div className="cat-pills">
              <button
                className={`cat-pill ${catalogCategory === 'all' ? 'active' : ''}`}
                onClick={() => setCatalogCategory('all')}
              >
                All ({ALL_VIEWS.length})
              </button>
              {categoryEntries.map(([key, meta]) => {
                const count = ALL_VIEWS.filter((v) => v.category === key).length;
                if (count === 0) return null;
                return (
                  <button
                    key={key}
                    className={`cat-pill ${catalogCategory === key ? 'active' : ''}`}
                    onClick={() => setCatalogCategory(key)}
                  >
                    {meta.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="catalog-grid">
              {showFilm && (
                <a className="kaifeng-feature" href="?view=beneath-kaifeng">
                  <small>Interactive documentary</small>
                  <strong>Beneath Kaifeng</strong>
                  <span>China and the rivers that shaped power</span>
                  <ChevronRight aria-hidden="true" />
                </a>
              )}
              {filteredCatalogViews.map((v) => (
                <button
                  key={v.id}
                  className={`catalog-card ${v.id === activeView.id ? 'active' : ''}`}
                  onClick={() => handleSelectView(v.id)}
                >
                  <div className="cc-top">
                    <span className="cc-cat">{VIEW_CATEGORIES[v.category].label}</span>
                    <span className="pill-badge">{v.badge}</span>
                  </div>
                  <div className="cc-title">{v.title}</div>
                  <div className="cc-sub">{v.subtitle}</div>
                </button>
              ))}
              {!showFilm && filteredCatalogViews.length === 0 && (
                <div className="catalog-empty">No matching views found.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Left View Inspector */}
      {panelOpen && (
        <aside className="glass sidebar">
          <div className="sidebar-scroll">
            <div className="view-header">
              <div className="view-cat-line">
                <span>{VIEW_CATEGORIES[activeView.category].label}</span>
                <span className="pill-badge">{activeView.badge}</span>
              </div>
              <h1>{activeView.title}</h1>
              <p>{activeView.subtitle}</p>
              {layers.some(layer => layer.id === viewId) && (
                <button className="stage-btn active studio-open" onClick={() => setStudio(true)}>
                  <Layers size={14} /> Open in Studio
                </button>
              )}
              {status && <div className="status-line">{status}</div>}
            </div>

            {/* Auto-Generated View Controls */}
            {activeView.ControlPanel ? (
              <section ref={featureBoxRef}>
                <activeView.ControlPanel values={controls} setControls={applyControlValues} flyTo={handleFlyTo} />
              </section>
            ) : activeView.controls.length > 0 && (
              <section className="panel-section">
                <h2>Controls</h2>
                {activeView.controls.map((ctrl) =>
                  ctrl.type === 'range' ? (
                    <div key={ctrl.id} className="control-range">
                      <div className="control-row-top">
                        <span>{ctrl.label}</span>
                        <span className="mono-val">
                          {ctrl.format
                            ? ctrl.format(Number(controls[ctrl.id] ?? ctrl.defaultValue))
                            : String(controls[ctrl.id] ?? ctrl.defaultValue)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step}
                        value={Number(controls[ctrl.id] ?? ctrl.defaultValue)}
                        onChange={(e) => handleControlChange(ctrl.id, parseFloat(e.target.value))}
                      />
                    </div>
                  ) : ctrl.type === 'select' ? (
                    <label key={ctrl.id} className="control-select">
                      <span>{ctrl.label}</span>
                      <select
                        value={String(controls[ctrl.id] ?? ctrl.defaultValue)}
                        onChange={(e) => handleControlChange(ctrl.id, e.target.value)}
                      >
                        {ctrl.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label key={ctrl.id} className="control-toggle">
                      <span>{ctrl.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(controls[ctrl.id] ?? ctrl.defaultValue)}
                        onChange={(e) => handleControlChange(ctrl.id, e.target.checked)}
                      />
                    </label>
                  )
                )}
              </section>
            )}

            {/* Legend */}
            <section className="panel-section">
              <h2>{activeView.legend.title}</h2>
              {activeView.legend.gradient && (
                <div className="legend-gradient" style={{ background: activeView.legend.gradient }} />
              )}
              <div className="legend-stops">
                {activeView.legend.stops.map((s) => (
                  <div key={s.label} className="legend-stop">
                    <span className="swatch" style={{ background: s.color }} />
                    <span>{s.label}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Selected Feature Inspector */}
            {selectedFeature && (
              <section ref={activeView.ControlPanel ? undefined : featureBoxRef} className="panel-section feature-box">
                <div className="feature-box-head">
                  <div>
                    <div className="feature-title">{selectedFeature.title}</div>
                    {selectedFeature.subtitle && (
                      <div className="feature-sub">{selectedFeature.subtitle}</div>
                    )}
                  </div>
                  <button
                    className="icon-btn-sm"
                    onClick={() => setSelectedFeature(null)}
                    aria-label="Close feature inspector"
                  >
                    <X size={14} />
                  </button>
                </div>
                <dl className="kv-list">
                  {Object.entries(selectedFeature.properties).map(([k, v]) => (
                    <div key={k} className="kv-row">
                      <dt>{k}</dt>
                      <dd>{String(v)}</dd>
                    </div>
                  ))}
                </dl>
                {selectedFeature.citation && (
                  <div className="citation-badge">{selectedFeature.citation}</div>
                )}
                {selectedFeature.url && (
                  <a
                    className="ext-link"
                    href={selectedFeature.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open primary source <ExternalLink size={12} />
                  </a>
                )}
                {selectedFeature.links?.map((link) => (
                  <a
                    key={link.url}
                    className="ext-link ext-link-more"
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {link.label} <ExternalLink size={12} />
                  </a>
                ))}
              </section>
            )}

            {/* Curated Fly-To Bookmarks */}
            <section className="panel-section">
              <h2>
                <Compass size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Explore Bookmarks
              </h2>
              <div className="bookmarks">
                {activeView.bookmarks.map((bm) => (
                  <button
                    key={bm.label}
                    className="bookmark-btn"
                    onClick={() => handlePickBookmark(bm)}
                  >
                    <div className="bm-label">{bm.label}</div>
                    <div className="bm-desc">{bm.description}</div>
                  </button>
                ))}
              </div>
            </section>

            <footer className="source-foot">
              <span>Data: </span>
              {activeView.source.url ? (
                <a href={activeView.source.url} target="_blank" rel="noreferrer">
                  {activeView.source.label}
                </a>
              ) : (
                <span>{activeView.source.label}</span>
              )}
            </footer>
          </div>
        </aside>
      )}

      {/* Bottom-Left Live Camera Telemetry */}
      <div className="glass telemetry">
        <span>z{telemetry.zoom.toFixed(2)}</span>
        <span className="sep">·</span>
        <span>
          {Math.abs(telemetry.lat).toFixed(3)}°{telemetry.lat >= 0 ? 'N' : 'S'},{' '}
          {Math.abs(telemetry.lng).toFixed(3)}°{telemetry.lng >= 0 ? 'E' : 'W'}
        </span>
        {telemetry.pitch > 1 && (
          <>
            <span className="sep">·</span>
            <span>pitch {Math.round(telemetry.pitch)}°</span>
          </>
        )}
      </div>
    </div>
  );
}

export default App;

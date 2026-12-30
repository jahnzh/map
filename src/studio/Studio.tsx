import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, Layers, SlidersHorizontal } from 'lucide-react';
import { isReady, layers, origin, project, selected } from './project';
import { graphicsAvailable, openStudioTab } from './launch';
import './studio.css';

export { receiveSelection } from './launch';

function creditLink(source: string) {
  const url = new URL(source);
  return url.pathname === '/map/studio-credits.html' ? './studio-credits.html' + url.hash : source;
}

function guard(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function Workspace({ ids, paused, resume }: { ids: string[]; paused: boolean; resume: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [message, setMessage] = useState('Starting RustGIS and preparing public layers…');
  const [sent, setSent] = useState(false);
  // Keep OSM's required on-map attribution visible even when credits must scroll.
  const choices = selected(ids);
  const osm = choices.find(layer => layer.id === 'a-thousand-lighthouses');
  const credits = osm ? [osm, ...choices.filter(layer => layer !== osm)] : choices;

  useLayoutEffect(() => {
    const iframe = frame.current!;
    const controller = new AbortController();
    const { signal } = controller;
    // Embed mode disables RustGIS's unload prompt. There is no reliable clean/save signal.
    window.addEventListener('beforeunload', guard, { signal });
    const timer = window.setTimeout(() => setMessage('Still waiting for RustGIS. Check WebGL2 or WebGPU, or try a new tab.'), 45000);
    let ready = false;
    let payload = '';
    function sendOnce() {
      if (!ready || !payload || signal.aborted) return;
      window.clearTimeout(timer);
      iframe.contentWindow!.postMessage({ rustgis: 'project', text: payload }, origin);
      payload = '';
      setSent(true);
      setMessage('');
    }
    window.addEventListener('message', event => {
      if (ready || !isReady(event, iframe.contentWindow)) return;
      ready = true;
      sendOnce();
    }, { signal });
    // Install the listener before navigation and skip the discarded Strict Mode setup.
    queueMicrotask(async () => {
      if (signal.aborted) return;
      iframe.setAttribute('credentialless', '');
      iframe.src = origin + '/?embed';
      try {
        payload = await project(ids, signal, iframe.clientWidth);
        sendOnce();
      } catch {
        if (signal.aborted) return;
        window.clearTimeout(timer);
        setMessage('Could not prepare the public layers. Check your connection and retry from Reset layers.');
      }
    });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [ids]);

  useEffect(() => {
    if (sent && !paused) frame.current?.focus();
  }, [sent, paused]);

  return (
    <div className="studio-canvas">
      {paused && <button className="studio-resume" onClick={resume}>Resume project</button>}
      <div className="studio-guide" id="studio-guide">
        <span className="studio-phone">For a wider map, tap × beside Data Sources, then ⌃ above the ribbon. </span>
        To focus Globe without closing the project, use browser Back or switch tabs and return.
      </div>
      {message && <p role="status">{message}</p>}
      <iframe title="RustGIS web application" aria-describedby="studio-guide" ref={frame} inert={!sent || paused}
        referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-downloads"
        onError={() => setMessage('RustGIS could not load. Try opening in a new tab.')} />
      <div className="studio-credits" aria-label="Data credits">
        {credits.map(layer => <a key={layer.id} href={creditLink(layer.source)} target="_blank" rel="noopener noreferrer">
          {layer.credit}
        </a>)}
        <button onClick={() => window.open(origin + '/?blank', '_blank', 'noopener,noreferrer')}>
          Open RustGIS directly (blank)
        </button>
      </div>
    </div>
  );
}

export function Studio({ view, close, selection }: { view: string; close: () => void; selection?: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ids, setIds] = useState(() => selection ?? layers.filter(layer => layer.id === view).map(layer => layer.id));
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const back = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => { back.current?.focus(); }, [running]);

  async function launch() {
    if (inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    setError('');
    const available = await graphicsAvailable();
    if (!dialog.current?.open) return;
    inFlight.current = false;
    setChecking(false);
    if (!available) {
      setError('Graphics unavailable. Enable hardware acceleration and restart your browser, or use a device with WebGL2 or WebGPU.');
      return;
    }
    resume();
    setRunning(true);
  }

  useEffect(() => {
    if (selection?.length) void launch();
  }, [selection]);

  function resume() {
    if (!history.state?.studio) history.pushState({ studio: true }, '');
    setPaused(false);
  }

  // Browser Back is outside the canvas's key handlers. Inert keeps the editor
  // from reclaiming focus while preserving the live project and its undo stack.
  useEffect(() => {
    if (!running) return;
    const release = () => setPaused(true);
    // Some RustGIS tools consume Alt + Left too. Switching browser tabs is
    // a browser-level keyboard route that the canvas cannot intercept.
    const onVisibility = () => {
      if (document.hidden && document.activeElement === dialog.current?.querySelector('iframe')) release();
    };
    window.addEventListener('popstate', release);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('popstate', release);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [running]);
  useLayoutEffect(() => {
    if (!paused) return;
    const focusGlobe = () => back.current?.focus();
    focusGlobe();
    document.addEventListener('visibilitychange', focusGlobe);
    return () => document.removeEventListener('visibilitychange', focusGlobe);
  }, [paused]);

  function leave(toLayers = false) {
    if (running && !window.confirm('Close this RustGIS project? Unsaved work will be lost. Cancel to save in RustGIS first.')) return;
    if (running && history.state?.studio && (!selection || toLayers)) history.back();
    if (toLayers) { setRunning(false); setPaused(false); }
    else close();
  }

  const newTab = (
    <button disabled={!ids.length || checking} title="Open the same public layers in a fresh Studio tab"
      onClick={() => {
        try { openStudioTab(ids); }
        catch { setError('New tabs are unavailable in this browser. Launch here instead.'); }
      }}>
      New tab <ExternalLink size={15}/>
    </button>
  );

  return <dialog ref={dialog} className="studio" aria-label="RustGIS Studio"
    onCancel={event => { event.preventDefault(); leave(); }}>
    <header>
      <button ref={back} onClick={() => leave()}><ArrowLeft size={16}/> Globe</button>
      <strong>RustGIS Studio</strong>
      {running && <button onClick={() => leave(true)}><SlidersHorizontal size={16}/> Reset layers</button>}
      {running && !selection && newTab}
      {running && error && <span role="alert">{error}</span>}
    </header>
    {running ? <Workspace ids={ids} paused={paused} resume={resume} /> : <main>
      <h1>Build a map in RustGIS</h1>
      <p>Choose full public GeoJSON snapshots. Globe filters, selections and camera stay here.
        Records without coordinates appear only in the attribute table. Keep the source credits when sharing.</p>
      <fieldset>
        <legend><Layers size={16}/> Public layers · {ids.length} selected</legend>
        {layers.map(layer => <div className="studio-layer" key={layer.id}>
          <label>
            <input type="checkbox" disabled={checking} checked={ids.includes(layer.id)} onChange={event =>
              setIds(event.target.checked ? [...ids, layer.id] : ids.filter(id => id !== layer.id))}/>
            <span><b><i style={{ background: layer.color }}/>{layer.name}</b>{layer.precision}</span>
          </label>
          <a href={creditLink(layer.source)} target="_blank" rel="noopener noreferrer">{layer.credit} ↗</a>
        </div>)}
      </fieldset>
      <section>
        <h2>Before you launch</h2>
        <p>Both options load web.rustgis.app, an external app with Google Analytics.
          Launch sends the selected public records and credits to the embedded app.
          New tab starts a fresh Studio with the same public layers and credits. The direct fallback opens RustGIS blank. Neither transfers globe state or private layers.</p>
        <p>Allow about 100 MB for WebAssembly. Requires WebGL2 or WebGPU.
          Use Add Data for imports, Edit and Analyze for tools, and Save to download your project before leaving.
          Only open files you trust with this external app.</p>
        {error && <p role="alert">{error}</p>}
        {checking && <p role="status">Checking graphics support…</p>}
      </section>
      <footer>
        <button className="studio-launch" disabled={!ids.length || checking} onClick={launch}>
          Launch RustGIS · {ids.length} {ids.length === 1 ? 'layer' : 'layers'}
        </button>
        {!selection && newTab}
      </footer>
    </main>}
  </dialog>;
}

import { selected } from './project.ts';

type Graphics = {
  webgl: () => WebGL2RenderingContext | null;
  gpu?: { requestAdapter(): Promise<{ requestDevice(): Promise<{ destroy(): void }> } | null> };
};

// Only called on launch. In particular, Chromium can expose navigator.gpu with no adapters.
export async function graphicsAvailable(graphics: Graphics = {
  webgl: () => document.createElement('canvas').getContext('webgl2'),
  gpu: (navigator as Navigator & Pick<Graphics, 'gpu'>).gpu,
}) {
  try {
    const gl = graphics.webgl();
    if (gl && !gl.isContextLost()) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    }
  } catch { /* Try WebGPU independently. */ }
  try {
    const adapter = await graphics.gpu?.requestAdapter();
    if (!adapter) return false;
    const device = await adapter.requestDevice();
    device.destroy();
    return true;
  } catch { return false; }
}

// A fresh first-party tab gets one selection from this user gesture. A copied URL,
// reload or forged query has no sender and cannot start RustGIS.
export function openStudioTab(ids: string[]) {
  const choices = selected(ids).map(layer => layer.id);
  const channel = new BroadcastChannel('studio-' + crypto.randomUUID());
  const timeout = setTimeout(() => channel.close(), 30000);
  channel.onmessage = event => {
    if (event.data !== 'picker') return;
    clearTimeout(timeout);
    channel.postMessage(choices);
    channel.close();
  };
  window.open('?studio#' + channel.name, '_blank', 'noopener,noreferrer');
}

export function receiveSelection() {
  const name = location.hash.slice(1);
  history.replaceState(null, '', location.pathname + '?studio');
  return new Promise<string[]>(resolve => {
    if (!/^studio-[a-f0-9-]{36}$/.test(name)) return resolve([]);
    const channel = new BroadcastChannel(name);
    const timeout = setTimeout(() => { channel.close(); resolve([]); }, 3000);
    channel.onmessage = event => {
      clearTimeout(timeout);
      channel.close();
      try { resolve(selected(event.data).map(layer => layer.id)); }
      catch { resolve([]); }
    };
    channel.postMessage('picker');
  });
}

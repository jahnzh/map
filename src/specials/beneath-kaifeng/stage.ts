import { WebGLRenderer, PCFSoftShadowMap, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { createShot as model } from './models';
import { evidence } from './maps/evidence';
import { film, bridgeSeconds, isMap } from './film';
import type { Source } from './timeline';

export interface Evidence {
  note?: string;
  sources?: readonly Source[];
}
interface Shot extends Evidence {
  scene: Scene;
  camera: PerspectiveCamera;
  update(p: number, aspect: number, reduced: boolean): void;
  dispose(): void;
  labels?(p: number): { text: string; world: [number, number, number]; priority?: number }[];
}
// Keep the atlas off the critical path for the opening street.
let maps: typeof import('./maps') | undefined;
export async function prepareMaps() {
  maps = await import('./maps');
}
function create(index: number, low: boolean): Shot {
  const { id } = film.shots[index];
  if (!isMap(id)) return model(id, low);
  if (!maps) throw new Error('Relief atlas is unavailable');
  return maps.createShot(id, low);
}

export function stillEvidence(index: number): Evidence {
  const { id } = film.shots[index];
  if (isMap(id)) return evidence[id as keyof typeof evidence];
  const shot = create(index, true);
  const { note, sources } = shot;
  shot.dispose();
  return { note, sources };
}

function annotate(layer: HTMLElement, shot: Shot, id: string, p: number, w: number, h: number) {
  const hydraulic = id === 'silt' || id === 'dujiangyan';
  const top = h <= 580 ? 64 : 88;
  const bottom = layer.clientHeight - 20;
  const labels = (shot.labels?.(p) ?? []).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const occupied: { x: number; y: number; half: number }[] = [];
  const limit = w < 600 ? 4 : 8;
  const pos = new Vector3();
  for (const label of labels) {
    pos.fromArray(label.world).project(shot.camera);
    const anchorX = Math.round(((1 + pos.x) * w) / 2);
    const anchorY = Math.round(((1 - pos.y) * h) / 2);
    if (Math.abs(pos.z) > 1 || anchorX < 0 || anchorX > w || anchorY < 0 || anchorY > h) continue;
    const n = occupied.length;
    const el = (layer.children[n] as HTMLElement) ?? layer.appendChild(document.createElement('span'));
    if (el.textContent !== label.text) el.textContent = label.text;
    const leader = hydraulic || isMap(id);
    const style = leader ? 'pointer' : id === 'street' ? 'year' : '';
    if (el.className !== style) el.className = style;
    const half = el.offsetWidth / 2 + 6;
    if (half * 2 > w) continue;
    // Keep the water and strata visible under their labels. Let the line
    // follow the projected point when the text needs to move in from an edge.
    const x = Math.round(Math.max(half, Math.min(w - half, anchorX)));
    const below =
      (id === 'rivers' && label.text === 'Yangtze' && anchorY + 20 <= bottom) ||
      (isMap(id) && anchorY < top + 20);
    const offset = hydraulic ? Math.min(52, h * 0.085) : leader ? (below ? -34 : 34) : 0;
    const y = Math.round(Math.min(bottom, Math.max(top, anchorY - offset)));
    if (
      Math.abs(anchorX - x) > half - 5 ||
      Math.abs(y + offset - anchorY) > 50 ||
      occupied.some((b) => Math.abs(y - b.y) < 32 && Math.abs(x - b.x) < half + b.half)
    )
      continue;
    if (leader) {
      const direction = anchorY < y ? -1 : 1;
      el.toggleAttribute('data-below', direction < 0);
      el.dataset.river = label.text === 'Yangtze' ? 'yangtze' : '';

      el.style.setProperty('--pin', anchorX - x + 'px');
      el.style.setProperty('--stem', Math.max(0, Math.abs(anchorY - y) - 13) + 'px');
    }
    occupied.push({ x, y, half });
    el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
    if (occupied.length === limit) break;
  }
  while (layer.children.length > occupied.length) layer.lastChild!.remove();
}

export function buildStage(canvas: HTMLCanvasElement, dissolve: HTMLCanvasElement, labels: HTMLElement) {
  const low =
    matchMedia('(pointer: coarse)').matches ||
    navigator.hardwareConcurrency <= 4 ||
    ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let fence: WebGLSync | null = null;
  const ctx = dissolve.getContext('2d')!;
  const cache = new Map<number, Shot>();
  function load(index: number) {
    if (!cache.has(index)) cache.set(index, create(index, low));
    return cache.get(index)!;
  }
  let w = 0,
    h = 0,
    preload = 0,
    active = -1;
  const fullBudget = low ? 720000 : 2100000;
  let budget = fullBudget;
  let drawnBudget = 0;
  let slow = 0;
  let previousFrame = 0;
  function draw(index: number, p: number, zoom: number) {
    const shot = load(index);
    // Modules perform their own frustum tests during update. A previous
    // player crop must never change the module's label choices on seek.
    if (shot.camera.view?.enabled) shot.camera.clearViewOffset();
    shot.update(p, w / h, false);
    const camera = shot.camera;
    const base = camera.zoom;
    // Follow the water downstream. Lift the overflow and narrow intake
    // into the clear space above the captions as they enter the foreground.
    const id = film.shots[index].id;
    if (id === 'dujiangyan') {
      const u = Math.max(0, Math.min(1, (p - 0.35) / 0.4));
      const rise = (h <= 420 ? 0.21 : 0.155) * u * u * (3 - 2 * u);
      camera.setViewOffset(w, h, 0, h * rise, w, h);
    }
    const regional = ['avulsion', 'breach', 'canal'].includes(id);
    if (regional || id === 'reservoir') {
      const lift = id === 'reservoir' ? 0.1 : 0.048;
      camera.setViewOffset(w, h, 0, h * lift, w, h);
    }
    camera.zoom *= zoom * (regional ? 0.87 : 1);
    camera.updateProjectionMatrix();
    renderer.render(shot.scene, camera);
    camera.zoom = base;
    if (zoom === 1) annotate(labels, shot, id, p, w, h);
    else camera.updateProjectionMatrix();
    return shot;
  }
  function warm(index: number) {
    const next = load(index);
    next.update(0, w / h, false);
    renderer.compile(next.scene, next.camera);
  }
  function render(time: number, running: boolean): Evidence {
    const before = performance.now();
    if (!canvas.clientWidth || !canvas.clientHeight) return {};
    const { index, shot, p } = film.at(time);
    if (active !== index) {
      clearTimeout(preload);
      active = index;
      previousFrame = 0;
      for (const [i, old] of cache) {
        if (i !== index && i !== index + 1) {
          old.dispose();
          cache.delete(i);
        }
      }
      if (film.shots[index + 1])
        preload = window.setTimeout(() => {
          try {
            if (isMap(film.shots[index + 1].id) && !maps) {
              void prepareMaps()
                .then(() => {
                  if (active === index) warm(index + 1);
                })
                .catch(console.warn);
              return;
            }
            warm(index + 1);
          } catch (error) {
            console.warn(error);
          }
        }, 600);
    }
    // Paused frames and manual seeks can afford the original pixel budget.
    const targetBudget = running ? budget : fullBudget;
    if (w !== canvas.clientWidth || h !== canvas.clientHeight || drawnBudget !== targetBudget) {
      drawnBudget = targetBudget;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      const scale = Math.min(devicePixelRatio, 1.6, Math.sqrt(targetBudget / (w * h)));
      renderer.setSize(Math.max(1, Math.floor(w * scale)), Math.max(1, Math.floor(h * scale)), false);
      dissolve.width = canvas.width;
      dissolve.height = canvas.height;
    }
    // Match the lens movement on both sides of a cut. The incoming shot
    // reaches its native composition at its first cue, including after seeks.
    const remaining = shot.end - time;
    const duration = bridgeSeconds(shot.id);
    const bridge = remaining < duration && !!film.shots[index + 1];
    let current: Shot;
    if (bridge) {
      const u = 1 - remaining / duration;
      const mix = u * u * (3 - 2 * u);
      const pullBack = ['street', 'dujiangyan', 'siege', 'wuhan'].includes(shot.id);
      const shift = pullBack ? -0.16 : 0.16;
      current = draw(index, p, 1 + mix * shift);
      ctx.drawImage(canvas, 0, 0);
      draw(index + 1, 0, 1 - (1 - mix) * shift);
      dissolve.style.opacity = String(1 - mix);
      labels.replaceChildren();
    } else {
      current = draw(index, p, 1);
      dissolve.style.opacity = '0';
    }
    // Frame intervals include GPU stalls that synchronous render timing misses.
    // Exclude arbitrary seeks, pauses and the first frame of a new shot.
    const interval = previousFrame ? before - previousFrame : 0;
    previousFrame = running && !bridge ? before : 0;
    slow = interval > 250 ? slow + 4 : interval > 64 ? slow + 1 : Math.max(0, slow - 1);
    if (running && slow >= 8 && canvas.width * canvas.height > 100000) {
      budget = Math.max(96000, canvas.width * canvas.height * (interval > 250 ? 0.4 : 0.7));
      slow = 0;
    }
    if (fence) gl.deleteSync(fence);
    fence = running ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    return current;
  }
  return {
    render,
    busy() {
      return fence && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED;
    },
    dispose() {
      if (fence) gl.deleteSync(fence);
      active = -1;
      clearTimeout(preload);
      cache.forEach((shot) => shot.dispose());
      cache.clear();
      renderer.dispose();
      labels.replaceChildren();
    },
  };
}

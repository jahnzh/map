import { WebGLRenderer, PCFSoftShadowMap, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { createShot as model } from './models';
import type { Pin } from './labels';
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

export function buildStage(canvas: OffscreenCanvas, low: boolean) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let pins: Pin[] = [];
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
      const lift = id === 'reservoir' ? 0.14 : 0.048;
      camera.setViewOffset(w, h, 0, h * lift, w, h);
    }
    camera.zoom *= zoom * (regional ? 0.87 : 1);
    camera.updateProjectionMatrix();
    renderer.render(shot.scene, camera);
    camera.zoom = base;
    pins =
      zoom === 1
        ? (shot.labels?.(p) ?? [])
            .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
            .map(({ text, world }) => {
              const { x, y, z } = new Vector3().fromArray(world).project(camera);
              return { text, x, y, z };
            })
        : [];
    camera.updateProjectionMatrix();
    return shot;
  }
  function warm(index: number) {
    const next = load(index);
    next.update(0, w / h, false);
    renderer.compile(next.scene, next.camera);
  }
  function render(time: number, running: boolean, width: number, height: number, ratio: number) {
    const before = performance.now();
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
        preload = self.setTimeout(() => {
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
    if (w !== width || h !== height || drawnBudget !== targetBudget) {
      drawnBudget = targetBudget;
      w = width;
      h = height;
      const scale = Math.min(ratio, 1.6, Math.sqrt(targetBudget / (w * h)));
      renderer.setSize(Math.max(1, Math.floor(w * scale)), Math.max(1, Math.floor(h * scale)), false);
    }
    // Match the lens movement on both sides of a cut. The incoming shot
    // reaches its native composition at its first cue, including after seeks.
    const remaining = shot.end - time;
    const duration = bridgeSeconds(shot.id);
    const bridge = remaining < duration && !!film.shots[index + 1];
    let current: Shot;
    let outgoing: ImageBitmap | undefined;
    let opacity = 0;
    if (bridge) {
      const u = 1 - remaining / duration;
      const mix = u * u * (3 - 2 * u);
      const pullBack = ['street', 'dujiangyan', 'siege', 'wuhan'].includes(shot.id);
      const shift = pullBack ? -0.16 : 0.16;
      current = draw(index, p, 1 + mix * shift);
      outgoing = canvas.transferToImageBitmap();
      draw(index + 1, 0, 1 - (1 - mix) * shift);
      opacity = 1 - mix;
    } else {
      current = draw(index, p, 1);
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
    if (gl.isContextLost()) throw Error('Lost WebGL context');
    const { note, sources } = current;
    return { image: canvas.transferToImageBitmap(), outgoing, opacity, pins, evidence: { note, sources } };
  }
  return {
    render,
    dispose() {
      active = -1;
      clearTimeout(preload);
      cache.forEach((shot) => shot.dispose());
      cache.clear();
      renderer.dispose();
      if (!gl.isContextLost()) renderer.forceContextLoss();
    },
  };
}

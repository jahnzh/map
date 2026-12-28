import { WebGLRenderer, PCFSoftShadowMap, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { createShot as model } from './models';
import { createShot as map } from './maps';
import { film } from './film';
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
function create(index: number, low: boolean): Shot {
  const { id } = film.shots[index];
  return (['rivers', 'canal', 'avulsion', 'breach', 'reservoir'].includes(id) ? map : model)(id, low);
}

export function stillEvidence(index: number): Evidence {
  const shot = create(index, true);
  const { note, sources } = shot;
  shot.dispose();
  return { note, sources };
}

function annotate(layer: HTMLElement, shot: Shot, p: number, w: number, h: number) {
  const labels = (shot.labels?.(p) ?? []).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const occupied: { x: number; y: number; half: number }[] = [];
  const limit = w < 600 ? 4 : 8;
  const pos = new Vector3();
  for (const label of labels) {
    pos.fromArray(label.world).project(shot.camera);
    const x = Math.round(((1 + pos.x) * w) / 2);
    const y = Math.round(((1 - pos.y) * h) / 2);
    if (Math.abs(pos.z) > 1 || y < 82 || y > layer.clientHeight - 18) continue;
    const n = occupied.length;
    const el = (layer.children[n] as HTMLElement) ?? layer.appendChild(document.createElement('span'));
    if (el.textContent !== label.text) el.textContent = label.text;
    const half = el.offsetWidth / 2 + 6;
    if (
      x < half ||
      x > w - half ||
      occupied.some((b) => Math.abs(y - b.y) < 32 && Math.abs(x - b.x) < half + b.half)
    )
      continue;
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
  let budget = low ? 720000 : 2100000;
  let slow = 0;
  function draw(index: number, p: number, zoom: number) {
    const shot = load(index);
    shot.update(p, w / h, false);
    const camera = shot.camera;
    const base = camera.zoom;
    camera.zoom *= zoom;
    camera.updateProjectionMatrix();
    renderer.render(shot.scene, camera);
    camera.zoom = base;
    if (zoom === 1) annotate(labels, shot, p, w, h);
    else camera.updateProjectionMatrix();
    return shot;
  }
  function render(time: number): Evidence {
    const before = performance.now();
    if (!canvas.clientWidth || !canvas.clientHeight) return {};
    const { index, shot, p } = film.at(time);
    if (active !== index) {
      clearTimeout(preload);
      active = index;
      for (const [i, old] of cache) {
        if (i !== index && i !== index + 1) {
          old.dispose();
          cache.delete(i);
        }
      }
      if (film.shots[index + 1])
        preload = window.setTimeout(() => {
          try {
            const next = load(index + 1);
            next.update(0, w / h, false);
            renderer.compile(next.scene, next.camera);
          } catch (error) {
            console.warn(error);
          }
        }, 600);
    }
    if (w !== canvas.clientWidth || h !== canvas.clientHeight) {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      const scale = Math.min(devicePixelRatio, 1.6, Math.sqrt(budget / (w * h)));
      renderer.setSize(Math.max(1, Math.floor(w * scale)), Math.max(1, Math.floor(h * scale)), false);
      dissolve.width = canvas.width;
      dissolve.height = canvas.height;
    }
    // Match the lens movement on both sides of a cut. The incoming shot
    // reaches its native composition at its first cue, including after seeks.
    const remaining = shot.end - time;
    const bridge = remaining < 1.6 && !!film.shots[index + 1];
    let current: Shot;
    if (bridge) {
      const u = 1 - remaining / 1.6;
      const mix = u * u * (3 - 2 * u);
      const pullBack = ['street', 'dujiangyan', 'siege', 'wuhan', 'return'].includes(shot.id);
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
    if (!bridge && performance.now() - before > 40 && ++slow >= 8 && budget > 450000) {
      budget *= 0.65;
      slow = 0;
      w = 0;
    }
    return current;
  }
  return {
    render,
    dispose() {
      clearTimeout(preload);
      cache.forEach((shot) => shot.dispose());
      cache.clear();
      renderer.dispose();
      labels.replaceChildren();
    },
  };
}

import type { buildStage } from './stage';
import { dissolve } from './edits';
import { film, isMap } from './film';

type Start = { kind: 'start'; low: boolean; force: boolean };
export type RequestFrame = {
  kind: 'draw';
  time: number;
  running: boolean;
  width: number;
  height: number;
  ratio: number;
};
type Stage = ReturnType<typeof buildStage>;
export type Rendered = ReturnType<Stage['render']>;
export type Reply =
  | { kind: 'ready' | 'still' }
  | ({ kind: 'frame'; time: number; width: number; height: number } & Rendered);

let stage: Stage | undefined;
let atlas: Promise<void> | undefined;
function fallback() {
  self.postMessage({ kind: 'still' });
}

async function start({ low, force }: Start) {
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { antialias: true, failIfMajorPerformanceCaveat: !force });
  if (!gl) return fallback();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  const software = /swiftshader|llvmpipe|softpipe|software|basic render|lavapipe/i.test(name);
  if (software && !force) return fallback();
  canvas.addEventListener('webglcontextlost', fallback);
  const module = await import('./stage');
  stage = module.buildStage(canvas, low || software);
  atlas = module.prepareMaps();
  atlas.catch(fallback);
  self.postMessage({ kind: 'ready' });
}

self.onmessage = async ({ data }: MessageEvent<Start | RequestFrame | { kind: 'close' }>) => {
  try {
    if (data.kind === 'close') {
      stage?.dispose();
      self.close();
      return;
    }
    if (data.kind === 'start') return await start(data);
    const { time, running, width, height, ratio } = data;
    const { shot, index } = film.at(time);
    if (isMap(shot.id) || (shot.end - time < dissolve(shot.id) && isMap(film.shots[index + 1]?.id)))
      await atlas;
    if (!stage) return;
    const result = stage.render(time, running, width, height, ratio);
    const transfer = [result.image];
    if (result.outgoing) transfer.push(result.outgoing);
    self.postMessage({ kind: 'frame', time, width, height, ...result }, { transfer });
  } catch (error) {
    console.warn(error);
    fallback();
  }
};

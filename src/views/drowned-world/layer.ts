import type { CustomLayerInterface } from 'maplibre-gl';
import { height, width } from './model';

export const layerId = 'drowned-world-relief';

// A latitude/longitude mesh projected by MapLibre, including polar caps.
// Duplicate the strip endpoints to join adjacent rows without visible triangles.
const vertex = `
out vec2 uv;
uniform float wrap;
void main() {
  int row = gl_VertexID / 516;
  int i = clamp(gl_VertexID % 516 - 1, 0, 513);
  uv = vec2(float(i / 2) / 256., float(row + i % 2) / 128.);
  float lat = clamp(uv.y - .5, -.49999, .49999) * 3.14159265;
  float y = .5 - asinh(tan(lat)) / 6.28318531;
  gl_Position = projectTile(vec2(uv.x + wrap, y));
}`;

const fragment = `#version 300 es
precision highp float;
precision highp isampler2D;
uniform isampler2D grid;
uniform float level, relief;
uniform bool coast;
in vec2 uv;
out vec4 color;
void main() {
  vec2 size = vec2(textureSize(grid, 0));
  vec2 cell = uv * size - .5;
  vec2 p = (floor(cell) + .5) / size;
  vec2 f = fract(cell);
  vec2 d = 1. / size;
  vec2 a = vec2(texture(grid, p).rg);
  vec2 b = vec2(texture(grid, p + vec2(d.x, 0)).rg);
  vec2 c = vec2(texture(grid, p + vec2(0, d.y)).rg);
  vec2 e = vec2(texture(grid, p + d).rg);
  vec2 surface = mix(mix(a,b,f.x), mix(c,e,f.x), f.y);
  float h = surface.x;
  float shade = clamp(surface.y / 2400., -.34, .34) * relief;
  float z = h - level;
  vec3 sea = mix(vec3(.22,.78,.79), vec3(.035,.30,.51), smoothstep(0.,1200.,-z));
  sea = mix(sea,vec3(.02,.055,.20),smoothstep(1200.,6500.,-z));
  vec3 land = mix(vec3(.96,.82,.54),vec3(.35,.58,.39),smoothstep(0.,650.,z));
  land = mix(land,vec3(.59,.39,.30),smoothstep(650.,3000.,z));
  land = mix(land,vec3(.99,.97,.87),smoothstep(3000.,5500.,z));
  vec3 rgb = (z > 0. ? land : sea) * (1. + shade);
  // Use the same surface as the simulation, with a screen-space stroke.
  float band = max(.001, fwidth(h) * .7);
  if (coast && min(min(a.x,b.x),min(c.x,e.x)) <= 0. && max(max(a.x,b.x),max(c.x,e.x)) > 0.) {
    rgb = mix(vec3(1.,.38,.48), rgb, smoothstep(.35,1.2,abs(h)/band));
  }
  color = vec4(rgb, 1.);
}`;

function compile(gl: WebGL2RenderingContext, source: string) {
  const program = gl.createProgram()!;
  for (const [type, code] of [[gl.VERTEX_SHADER, source], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getAttachedShaders(program)?.map(s => gl.getShaderInfoLog(s)).join(' ');
    gl.deleteProgram(program);
    throw new Error(log || 'Unable to draw terrain');
  }
  return program;
}

// Central differences keep the directional shading continuous at cell edges.
// Wrap at the date line and repeat edge rows at the poles.
function withShading(grid: Int16Array) {
  const pixels = new Int16Array(grid.length * 2);
  for (let i = 0; i < grid.length; i++) {
    const x = i % width;
    const east = grid[x === width - 1 ? i - width + 1 : i + 1];
    const west = grid[x === 0 ? i + width - 1 : i - 1];
    const north = grid[i + width] ?? grid[i];
    const south = grid[i - width] ?? grid[i];
    pixels[2 * i] = grid[i];
    pixels[2 * i + 1] = east - west + south - north;
  }
  return pixels;
}

export function terrainLayer(grid: Int16Array, state: { level: number; coast: boolean; relief: number }): CustomLayerInterface {
  const programs = new Map<string, WebGLProgram>();
  let texture: WebGLTexture;
  return {
    id: layerId,
    type: 'custom',
    onAdd(_, gl) {
      texture = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16I, width, height, 0, gl.RG_INTEGER, gl.SHORT, withShading(grid));
      gl.bindTexture(gl.TEXTURE_2D, null);
    },
    render(gl, { shaderData, defaultProjectionData: projection }) {
      const { variantName, vertexShaderPrelude, define } = shaderData;
      let program = programs.get(variantName);
      if (!program) {
        program = compile(gl, `#version 300 es\n${vertexShaderPrelude}\n${define}\n${vertex}`);
        programs.set(variantName, program);
      }
      gl.useProgram(program);
      const loc = (name: string) => gl.getUniformLocation(program!, name);
      gl.uniformMatrix4fv(loc('u_projection_matrix'), false, projection.mainMatrix);
      gl.uniformMatrix4fv(loc('u_projection_fallback_matrix'), false, projection.fallbackMatrix);
      gl.uniform4fv(loc('u_projection_tile_mercator_coords'), projection.tileMercatorCoords);
      gl.uniform4fv(loc('u_projection_clipping_plane'), projection.clippingPlane);
      gl.uniform4fv(loc('u_projection_tile_origin'), projection.tileOrigin);
      gl.uniform2fv(loc('u_projection_tile_origin_position'), projection.tileOriginPosition);
      gl.uniform1f(loc('u_projection_transition'), projection.projectionTransition);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(loc('grid'), 0);
      gl.uniform1f(loc('level'), state.level);
      gl.uniform1f(loc('relief'), state.relief);
      gl.uniform1i(loc('coast'), Number(state.coast));
      const copies = projection.projectionTransition > 0 ? 0 : 2;
      for (let wrap = -copies; wrap <= copies; wrap++) {
        gl.uniform1f(loc('wrap'), wrap);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 516 * 128);
      }
    },
    onRemove(_, gl) {
      gl.deleteTexture(texture);
      for (const program of programs.values()) gl.deleteProgram(program);
      programs.clear();
    },
  };
}

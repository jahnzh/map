import * as T from 'three'
import atlas from './atlas.json'

const D = Math.PI / 180
const axis = new T.Vector3(1, 0, 0)

function grid({ data, w, h }: { data: string; w: number; h: number }) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  const values = Float32Array.from({ length: w * h }, (_, i) => view.getInt16(2 * i, true))
  return (x: number, y: number) => {
    const i = Math.min(w - 2, Math.max(0, Math.floor(x)))
    const j = Math.min(h - 2, Math.max(0, Math.floor(y)))
    const a = j * w + i
    const u = T.MathUtils.clamp(x - i, 0, 1),
      v = T.MathUtils.clamp(y - j, 0, 1)
    return (
      (values[a] * (1 - u) + values[a + 1] * u) * (1 - v) +
      (values[a + w] * (1 - u) + values[a + w + 1] * u) * v
    )
  }
}

function dem(r: typeof atlas.asia) {
  const sample = grid(r)
  return (x: number, y: number) => sample((x - r.west) / r.step, (r.north - y) / r.step)
}

// A finer mesh over the subject, coarser rings towards the horizon.
function ticks(a: number, b: number, l: number, r: number, outer: number, inner: number) {
  const middle = Array.from({ length: Math.ceil((r - l) / inner) }, (_, i) => l + i * inner)
  function fringe(start: number, end: number) {
    const side: number[] = []
    let step = inner
    const direction = Math.sign(end - start)
    for (let t = start; Math.abs(end - t) > step * 1.1; step = Math.min(step * 1.23, outer)) {
      t += direction * step
      side.push(t)
    }
    return [...side, end]
  }
  return [...fringe(l, a).reverse(), ...middle, r, ...fringe(r, b)]
}

function surface(
  xs: number[],
  ys: number[],
  sample: (x: number, y: number) => number,
  place: (x: number, y: number, h: number) => T.Vector3,
  lake?: T.DataTexture,
) {
  const w = xs.length,
    h = ys.length
  const geom = new T.PlaneGeometry(1, 1, w - 1, h - 1)
  const pos = geom.getAttribute('position'),
    extra = new T.BufferAttribute(new Float32Array(w * h * 3), 3)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = xs[i],
        y = ys[j],
        e = sample(x, y)
      const p = place(x, y, e)
      pos.setXYZ(j * w + i, p.x, p.y, p.z)
      extra.setXYZ(j * w + i, x, y, e)
    }
  geom.setAttribute('geo', extra)
  geom.computeVertexNormals()
  const material = new T.ShaderMaterial({
    uniforms: { water: { value: lake }, epoch: { value: 0 }, time: { value: 0 }, spacing: { value: 5 } },
    defines: lake ? { LAKE: 1 } : {},
    vertexShader: `
      attribute vec3 geo;
      varying vec3 g, n, world;
      varying vec2 tex;
      void main(){
        tex=uv;g=geo;n=normal;world=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform sampler2D water;
      uniform float epoch, time, spacing;
      varying vec3 g,n,world;
      varying vec2 tex;
      float ink(float u){
        float w=max(fwidth(u),.00001);
        return (1.-smoothstep(.0,w*.9,abs(fract(u+.5)-.5)))*(1.-smoothstep(.15,.65,w));
      }
      void main(){
        vec3 normal=normalize(n);
        vec3 light=normalize(vec3(-.85,.55,-.58));
        float h=max(g.z,0.);
        vec3 lowland=vec3(.42,.255,.111);
        vec3 jade=vec3(.064,.135,.097);
        vec3 land=mix(lowland,jade,smoothstep(60.,1050.,h));
        land=mix(land,vec3(.51,.395,.235),smoothstep(1550.,4700.,h));
        land=mix(land,vec3(.96,.81,.58),smoothstep(4700.,6100.,h));
        float wet=1.-smoothstep(-1.,1.,g.z);
        vec3 sea=mix(vec3(.008,.073,.083),vec3(.003,.016,.033),smoothstep(.0,3500.,-g.z));
        sea+=.038*exp(-abs(g.z)*.052);
        #ifdef LAKE
          vec4 masks=texture2D(water,tex);
          wet=mix(masks.r,masks.g,epoch);
          land=mix(vec3(.38,.22,.085),vec3(.025,.115,.08),smoothstep(70.,400.,h));
          land=mix(land,vec3(.29,.26,.146),smoothstep(500.,1350.,h));
          sea=vec3(.015,.46,.42)+vec3(.19,.31,.29)*sin(205.*world.z+4.*sin(32.*world.x)+time)*.08;
          if(epoch>.5)sea=mix(sea,vec3(.027,.235,.246),masks.r);
        #else
          float meridian=ink(g.x/spacing)+ink(g.y/spacing);
          land+=.043*meridian;
          sea+=.014*meridian;
        #endif
        float direct=max(0.,dot(normal,light));
        float contour=ink(g.z/150.);
        vec3 color=mix(land*(.24+1.68*direct)*(1.-.18*contour),sea,wet);
        vec3 eye=normalize(cameraPosition-world);
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
        color*=.92+.16*grain;
        #ifndef LAKE
          float rim=1.-clamp(dot(normalize(world+vec3(0.,57.296,0.)),eye),0.,1.);
          color+=vec3(.12,.35,.41)*pow(rim,4.);
          color*=.55+.45*smoothstep(-.25,.23,dot(light,normalize(world+vec3(0.,57.296,0.))));
        #endif
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  })
  return new T.Mesh(geom, material)
}

export function earth(global: boolean, low: boolean) {
  const world = dem(atlas.world),
    asia = dem(atlas.asia),
    plain = dem(atlas.plain)
  function elevation(x: number, y: number) {
    if (y === 90) return 0
    if (!global && x >= 110 && x <= 123 && y >= 29.9 && y <= 40.9) {
      const f = T.MathUtils.smoothstep(Math.min(x - 110, 123 - x, y - 29.9, 40.9 - y), 0, 0.95)
      return T.MathUtils.lerp(asia(x, y), plain(x, y), f)
    }
    if (x >= 87 && x <= 139 && y >= 21 && y <= 53) {
      const f = global ? T.MathUtils.smoothstep(Math.min(x - 87, 139 - x, y - 21, 53 - y), 0, 5) : 1
      return T.MathUtils.lerp(world(x, y), asia(x, y), f)
    }
    return world(x, y)
  }
  function place(x: number, y: number, h = elevation(x, y)) {
    const lon = (x - (global ? 108 : 116)) * D,
      lat = y * D
    const r = 1 / D + Math.pow(Math.max(0, h), 0.79) * (global ? 0.0018 : 0.00079)
    const v = new T.Vector3(Math.cos(lat) * Math.sin(lon), Math.cos(lat) * Math.cos(lon), -Math.sin(lat))
    v.multiplyScalar(r).applyAxisAngle(axis, (global ? 34 : 36) * D)
    v.y -= 1 / D
    return v
  }
  const step = low ? 2.08 : 1.25
  const xs = global
    ? ticks(-180, 180, 87, 139, 2.08 * step, 0.155 * step)
    : ticks(85, 147, 106, 127, 0.74 * step, 0.068 * step)
  const ys = global
    ? ticks(-85, 85, 21, 53, 2.08 * step, 0.155 * step)
    : ticks(14, 58, 26, 46, 0.74 * step, 0.068 * step)
  if (global) ys.push(90)
  const mesh = surface(xs, ys.reverse(), elevation, place)
  mesh.material.uniforms.spacing.value = global ? 5 : 1
  return { mesh, place }
}

export function gorge(low: boolean) {
  const sample = grid(atlas.reservoir)
  const bits = atob(atlas.reservoir.masks),
    data = new Uint8Array(500 * 300 * 4)
  for (let i = 0; i < 500 * 300; i++) {
    const pair = bits.charCodeAt(i >> 2) >> ((i % 4) * 2)
    data[4 * i] = 255 * (pair & 1)
    data[4 * i + 1] = 255 * ((pair >> 1) & 1)
  }
  const texture = new T.DataTexture(data, 500, 300)
  texture.flipY = true
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  const place = (x: number, y: number, e = 65) =>
    new T.Vector3((x - 450) / 100, Math.max(0, e - 65) * 0.00043, (y - 250) / 100)
  const coords = (start: number, count: number) =>
    Array.from({ length: count + 1 }, (_, i) => start + i).filter(
      (i) => (i - start) % (low ? 4 : 2) === 0,
    )
  // Set the bed of the relief model beneath the two observed masks to
  // one display plane. The fragment shader alone determines water extent.
  const height = (x: number, y: number) => {
    const e = sample((x - 200) / 2, (y - 100) / 2)
    const r = low ? 4 : 2
    for (let j = Math.max(y - r, 100); j <= Math.min(399, y + r); j++)
      for (let i = Math.max(x - r, 200); i <= Math.min(699, x + r); i++) {
        const k = 4 * ((j - 100) * 500 + i - 200)
        if (data[k] || data[k + 1]) return 65
      }
    return e
  }
  const mesh = surface(coords(200, 500), coords(100, 300), height, place, texture)
  return { mesh, place, texture }
}

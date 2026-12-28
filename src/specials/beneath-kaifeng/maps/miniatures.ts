import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Each illustration is baked into one draw. Dimensions are in model units.
function workshop() {
  const pieces: T.BufferGeometry[] = []
  function put(
    g: T.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const geo = g.index ? g.toNonIndexed() : g
    if (geo !== g) g.dispose()
    geo.deleteAttribute('uv')
    geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z)
    const c = new T.Color(color)
    const colors = new T.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3), 3)
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b)
    geo.setAttribute('color', colors)
    pieces.push(geo)
  }
  function box(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    put(new T.BoxGeometry(w, h, l), c, x, y, z, rx, ry, rz)
  }
  function finish() {
    const geometry = mergeGeometries(pieces)
    for (const piece of pieces) piece.dispose()
    const m = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }),
    )
    m.castShadow = true
    m.receiveShadow = true
    return m
  }
  return { box, put, finish }
}

export function barge() {
  const { put, box, finish } = workshop()
  const wood = 0x503025,
    trim = 0xd39348
  const hull = new T.Shape()
  hull.moveTo(-0.96, 0)
  hull.lineTo(-0.69, -0.235)
  hull.lineTo(0.72, -0.235)
  hull.lineTo(1, 0.0)
  hull.lineTo(0.72, 0.235)
  hull.lineTo(-0.69, 0.235)
  hull.closePath()
  put(
    new T.ExtrudeGeometry(hull, {
      depth: 0.12,
      bevelSize: 0.025,
      bevelThickness: 0.04,
      bevelSegments: 1,
    }),
    wood,
    0,
    0.05,
    0,
    -Math.PI / 2,
  )
  box(0x9c6336, 0, 0.213, 0, 1.43, 0.018, 0.445)
  for (const side of [-1, 1]) {
    box(trim, 0, 0.236, side * 0.243, 1.46, 0.03, 0.028)
    box(0xa43c1c, 0, 0.139, side * 0.26, 1.45, 0.046, 0.016)
    for (let j = -6; j <= 6; j++) box(wood, j * 0.108, 0.25, side * 0.23, 0.014, 0.092, 0.018)
    box(wood, 0, 0.29, side * 0.23, 1.46, 0.019, 0.022)
    for (const d of [-1, 1])
      box(trim, d * 0.85, 0.245, side * 0.122, 0.38, 0.05, 0.035, 0, d * side * 0.707, d * 0.22)
    box(0x744025, -0.49, 0.366, side * 0.16, 0.37, 0.29, 0.026)
    for (let i = 0; i < 4; i++) box(0x281f19, -0.61 + 0.083 * i, 0.395, side * 0.18, 0.055, 0.087, 0.012)
    box(0x372a26, -0.49, 0.53, side * 0.118, 0.52, 0.044, 0.27, -side * 0.29)
    for (let i = 0; i < 11; i++)
      box(0x62483a, -0.715 + 0.046 * i, 0.556, side * 0.118, 0.01, 0.015, 0.27, -side * 0.29)
  }
  for (let i = 0; i < 5; i++)
    for (let j = -1; j <= 1; j++) {
      const x = -0.18 + 0.184 * i,
        z = j * 0.137
      put(new T.CylinderGeometry(0.069, 0.057, 0.156, 10), 0xc68337, x, 0.306, z)
      put(new T.TorusGeometry(0.067, 0.008, 4, 12), wood, x, 0.369, z, Math.PI / 2)
      put(new T.SphereGeometry(0.063, 9, 5).scale(1, 0.63, 1), 0xffcf62, x, 0.384, z)
      for (let k = 0; k < 6; k++)
        put(
          new T.IcosahedronGeometry(0.012),
          k % 2 ? 0xffdb74 : 0xe29d31,
          x + 0.037 * Math.cos(k),
          0.418,
          z + 0.037 * Math.sin(k),
        )
    }
  put(new T.CylinderGeometry(0.012, 0.021, 1.25, 8), wood, 0.295, 0.852, 0.025)
  // Battened cloth, tapering towards the head.
  for (let i = 0; i < 6; i++) {
    const w = 0.63 - 0.042 * i
    const y = 0.61 + i * 0.125
    for (let k = -3; k <= 3; k++) {
      box(
        i % 2 ? 0xf0c381 : 0xeeb474,
        0.26 + 0.007 * k * k,
        y,
        0.015 + (k * w) / 7,
        0.015,
        0.123,
        w / 6.7,
        0,
        0.17 * k,
      )
    }
    box(wood, 0.314, y + 0.06, 0.015, 0.018, 0.015, w + 0.04)
  }
  box(0xc03c22, 0.149, 1.42, 0.023, 0.29, 0.083, 0.014, 0, 0.19, -0.11)
  return finish()
}

export function wheat(low: boolean) {
  const { put, box, finish } = workshop()
  const n = low ? 9 : 15
  for (let j = 0; j < 7; j++) {
    const z = (j - 3) * 0.112
    box(0x5a3719, 0, 0.01, z, 1.27, 0.028, 0.09)
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1) - 0.5) * 1.17 + 0.018 * Math.sin(j * 5 + i)
      const bend = 0.08 + 0.1 * Math.cos(i * 5 + j)
      const y = 0.31 + 0.06 * Math.sin(i * 3 + j * 2)
      const gold = (i + j) % 3 ? 0xffbc37 : 0xffdf70
      put(new T.CylinderGeometry(0.004, 0.007, y, 4), 0xbb8023, x, y / 2, z, 0, 0, -bend)
      for (let k of [-1, 1]) {
        put(new T.ConeGeometry(0.014, 0.18, 4), 0xd69229, x + k * 0.043, y * 0.58, z, 0, 0, -k * 0.64)
        for (let l = 0; l < 5; l++) {
          put(
            new T.OctahedronGeometry(0.016).scale(0.7, 1.65, 0.75),
            gold,
            x + (y / 2 + l * 0.016) * bend + k * 0.01,
            y + l * 0.017,
            z,
            0,
            0,
            -k * 0.42 - bend,
          )
        }
        put(
          new T.ConeGeometry(0.003, 0.086, 3),
          gold,
          x + (y / 2 + 0.065) * bend + k * 0.015,
          y + 0.106,
          z,
          0,
          0,
          -k * 0.18 - bend,
        )
      }
    }
  }
  return finish()
}

export function dam() {
  const { box, finish } = workshop()
  const concrete = 0xe1cdac
  box(0x907957, 0, 0.023, 0, 0.366, 0.048, 0.052)
  for (let i = -12; i <= 12; i++) {
    const x = i * 0.014
    box(concrete, x, 0.049, 0, 0.012, 0.035, 0.026)
    box(0xb5a589, x, 0.028, 0.022, 0.008, 0.055, 0.024, 0.36)
    if (Math.abs(i) > 4) box(0xe5d3b9, x, 0.021, 0.054, 0.014, 0.04, 0.051)
    if (i % 6 === 0) {
      for (const dx of [-0.009, 0.009]) box(0xb8431a, x + dx, 0.08, 0, 0.003, 0.022, 0.011)
      box(0xb8431a, x, 0.092, 0, 0.024, 0.004, 0.011)
    }
  }
  box(0xffedce, 0, 0.068, 0, 0.365, 0.004, 0.022)
  return finish()
}

export function shadow(w: number, d: number) {
  const blob = new T.Mesh(
    new T.CircleGeometry(1, 40),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec2 st; void main(){st=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec2 st; void main(){gl_FragColor=vec4(.034,.021,.009,.72*(1.-smoothstep(.2,1.,length(st))));}',
    }),
  )
  blob.rotation.x = -Math.PI / 2
  blob.scale.set(w, d, 1)
  blob.renderOrder = 10
  return blob
}

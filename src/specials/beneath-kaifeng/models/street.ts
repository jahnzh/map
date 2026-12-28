import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from 'three'
import {
  type Studio,
  type Label,
  workshop,
  grid,
  gold,
  wood,
  red,
  ink,
  tile,
  ease,
  mix,
} from './stage.ts'

function lantern(lanternShape: T.BufferGeometry, s: Studio, x: number, y: number, z: number, h = 0.55) {
  const { post, rod, hoop } = s
  const shade = lanternShape
  s.stamp(shade, 0xf4431f, x, y, z, h * 0.84, h, h * 0.84)
  for (const sign of [-1, 1]) {
    post(ink, x, y + sign * h * 0.48, z, h * 0.43, h * 0.1, h * 0.43)
    post(gold, x, y + sign * h * 0.422, z, h * 0.49, h * 0.038, h * 0.49)
  }
  for (let i = 0; i < 5; i++) hoop(0xa02418, x, y, z, h * 0.84, h, h * 0.35, 0, i * 0.628)
  rod(ink, [x, y + h * 0.5, z], [x, y + 0.64, z], 0.016)
  post(gold, x, y - 0.59 * h, z, 0.055, 0.12, 0.055)
  post(red, x, y - 0.84 * h, z, 0.064, 0.36 * h, 0.064)
}

function bicycle(s: Studio, x: number, z: number) {
  const { hoop, rod, box, shadow } = s
  const paint = 0x296260
  for (const k of [-1, 1]) {
    const a = z + 0.55 * k
    hoop(ink, x, 0.36, a, 0.67, 0.67, 1, 0, 1.57)
    hoop(0xadaba1, x, 0.36, a, 0.62, 0.62, 0.38, 0, 1.57)
    for (let i = 0; i < 10; i++)
      rod(
        0xaba498,
        [x, 0.36 + 0.31 * Math.sin(i * 0.314), a + 0.31 * Math.cos(i * 0.314)],
        [x, 0.36 - 0.31 * Math.sin(i * 0.314), a - 0.31 * Math.cos(i * 0.314)],
        0.006,
      )
    rod(paint, [x, 0.36, a], [x, 0.29, z], 0.032)
    rod(paint, [x, 0.36, a], [x, 0.82, z + k * (k < 0 ? 0.13 : 0.43)], 0.035)
    rod(paint, [x, 0.29, z], [x, 0.82, z + k * (k < 0 ? 0.13 : 0.43)], 0.046)
    shadow(x, 0.002, a, 0.46, 0.69)
  }
  rod(paint, [x, 0.82, z - 0.13], [x, 0.82, z + 0.43], 0.032)
  rod(ink, [x, 0.8, z - 0.13], [x, 0.96, z - 0.16], 0.036)
  box(ink, x, 0.96, z - 0.16, 0.15, 0.067, 0.26)
  rod(ink, [x, 0.8, z + 0.43], [x, 1.09, z + 0.39], 0.033)
  rod(ink, [x - 0.28, 1.09, z + 0.39], [x + 0.28, 1.09, z + 0.39], 0.033)
  hoop(ink, x - 0.06, 0.29, z, 0.22, 0.22, 0.65, 0, 1.57)
}

export function lane(s: Studio, wuhan = false) {
  const { box, post, shadow, rod, pick, rnd, stone } = s
  const lanternShape = new T.SphereGeometry(0.5, 16, 10)
  const roofs = [tile, 0x344242, 0x485358, 0x42484e]
  const wall = [0x777570, 0xa29886, 0x787876, 0xbeb5a1]
  for (let i = 0; i < 54; i++) {
    const z = -0.21 - i * 0.42
    for (let j = -6; j <= 6; j++) {
      box(pick(wall), j * 0.59 + (i % 2) * 0.28, -0.057, z, 0.58, 0.11, 0.412, 0, rnd() * 0.013)
    }
  }
  box(ink, 0, -0.17, -14, 9, 0.13, 28)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const z = -2.25 - i * 4.5,
        h = (i % 3 === 2 ? 3.45 : 6.2) + rnd() * 0.35
      const f = 3.16 * side
      box(pick(wall), 5 * side, h * 0.5, z, 3.7, h, 4.49)
      box(tile, f, 0.185, z, 0.65, 0.37, 4.48)
      shadow(f, 0.01, z, 2.65, 7)
      for (const y of h > 5 ? [0.5, 3.6] : [0.5]) {
        box(ink, 3.13 * side, y + 0.94, z, 0.1, 2.15, 4.04)
        for (let j = -3; j <= 3; j++) {
          const a = z + j * 0.54
          box(
            pick([0x352924, 0x302926, 0x594232, 0xa66735]),
            3.07 * side,
            y + 0.93,
            a,
            0.05,
            1.98,
            0.485,
          )
          box(wood, 3.02 * side, y + 0.95, a + 0.27, 0.13, 2.2, 0.086)
          for (let k = 0; k < 4; k++) box(wood, 3.02 * side, y + 0.63 + k * 0.36, a, 0.083, 0.043, 0.53)
          for (let k = -1; k <= 1; k++)
            box(wood, 3.02 * side, y + 1.19, a + k * 0.12, 0.057, 1.34, 0.025)
        }
        for (let j = -1; j <= 1; j++) {
          post(0x452721, 2.89 * side, y + 1.08, z + j * 2.04, 0.198, 2.65, 0.198)
          post(0x736455, 2.89 * side, y - 0.15, z + j * 2.04, 0.31, 0.36, 0.31)
          for (let k = 0; k < 3; k++)
            box(
              wood,
              2.88 * side,
              y + 2.17 + k * 0.11,
              z + j * 2.04,
              0.33 + k * 0.26,
              0.12,
              0.29 + k * 0.2,
            )
        }
        box(wood, 2.8 * side, y + 2.18, z, 0.29, 0.24, 4.51)
        box(0xc69859, 2.64 * side, y + 2.13, z, 0.034, 0.036, 4.5)
      }
      // Tiled awnings follow a curved profile with raised corners.
      for (const roof of h > 5 ? [3, h] : [h]) {
        const edge = (u: number, t: number): [number, number, number] => [
          side * (1.98 + u * 2.6),
          roof + 0.85 * u * u + 0.19 * Math.pow(2 * t - 1, 6) * (1 - u),
          z + 4.5 * (t - 0.5),
        ]
        s.solid(grid(6, 20, edge), tile)
        for (let k = 0; k <= (s.low ? 13 : 23); k++) {
          const t = k / (s.low ? 13 : 23)
          for (let j = 0; j < 3; j++) rod(pick(roofs), edge(j / 3, t), edge((j + 1) / 3, t), 0.105)
        }
        box(ink, 2.25 * side, roof - 0.08, z, 0.42, 0.17, 4.48)
      }
      if (i % 2 === 0 || side === 1) lantern(lanternShape, s, 2.22 * side, 2.24, z + 1.58)
      if (!wuhan && i < 3) {
        if (i !== 1 || side > 0) bicycle(s, side * 2.26, z + side * 0.9)
        for (let k = 0; k < 3; k++) {
          const a = z + 1.7 - k * 0.32
          post(wood, side * 2.65, 0.37, a, 0.32, 0.36, 0.32)
          for (let j = 0; j < 8; j++)
            stone(
              pick([0x566633, 0x384326, 0xa29640]),
              side * (2.6 + rnd() * 0.28),
              0.6 + rnd() * 0.27,
              a + rnd() * 0.24,
              0.16,
              0.49,
              0.2,
              rnd(),
              rnd(),
              rnd(),
            )
        }
      }
    }
  }
  if (!wuhan)
    for (let k = 0; k < 4; k++) {
      const z = -1.2 - k * 6.5
      post(tile, -2.4, 3.84, z, 0.146, 7.7, 0.146)
      box(ink, -2.4, 7.34, z, 1.5, 0.07, 0.07)
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 10; j++) {
          const point = (u: number): [number, number, number] => [
            -2.9 + i * 0.49,
            7.4 - (0.3 + i * 0.19) * Math.sin(Math.PI * u),
            z - 6.5 * u,
          ]
          rod(ink, point(j * 0.1), point((j + 1) * 0.1), 0.021)
        }
      for (let j = 0; j < 12; j++) {
        const point = (u: number): [number, number, number] => [
          6 * u - 3,
          5.52 - 0.97 * Math.sin(Math.PI * u),
          z - 1.6 * u,
        ]
        rod(ink, point(j / 12), point((j + 1) / 12), 0.024)
      }
    }
  if (!wuhan) {
    for (let j = -1; j <= 1; j += 2) {
      box(tile, j * 2.95, 2.35, -20, 3, 4.7, 3)
      post(red, j * 1.42, 2, -18.4, 0.24, 4, 0.24)
    }
    for (let k = 0; k < 2; k++) {
      box(wood, 0, 4.3 + k * 1.68, -20, 7 - k, 1.35, 3.2)
      for (let j = -9; j <= 9; j++) box(ink, j * 0.32, 4.5 + k * 1.68, -18.3, 0.17, 0.9, 0.1)
      for (let j = -28; j <= 28; j++)
        rod(
          ink,
          [j * 0.15, 5 + k * 1.68 + 0.47 * (j / 28) ** 6, -17.4],
          [j * 0.132, 6 + k * 1.68, -20],
          0.18,
        )
    }
  }
  for (let j = 0; j < 15; j++) {
    const x = (rnd() - 0.5) * 27,
      h = 7 + rnd() * 10
    box(0x777266, x, h * 0.5, -35 - rnd() * 6, 4, h, 5)
  }
}

function porcelain(s: Studio, x: number, y: number, z: number, r: number) {
  const g = new T.LatheGeometry(
    [
      [0, 0.12],
      [0.32, 0.12],
      [0.32, 0],
      [0.43, 0],
      [0.43, 0.12],
      [0.76, 0.32],
      [0.96, 0.69],
      [1, 0.8],
      [0.94, 0.8],
      [0.86, 0.64],
      [0.7, 0.37],
      [0.44, 0.22],
      [0, 0.22],
    ].map(([a, b]) => new T.Vector2(a, b)),
    28,
  )
  s.stamp(g, 0xfff2d1, x, y, z, r, r, r)
  for (const [a, b] of [
    [0.75, 0.98],
    [0.68, 0.96],
    [0.19, 0.56],
  ])
    s.hoop(0x184573, x, y + a * r, z, 2 * r * b, 2 * r * b, 0.42, -Math.PI / 2)
  for (let j = 0; j < 22; j++)
    s.stone(
      0x25517b,
      x + 0.827 * r * Math.cos(j * 0.2856),
      y + 0.46 * r,
      z + 0.827 * r * Math.sin(j * 0.2856),
      0.13 * r,
      0.28 * r,
      0.13 * r,
    )
  s.shadow(x, y, z, r * 3, r * 2)
}

function section(s: Studio, siege: boolean) {
  const { rnd, pick, stone, box, shadow } = s
  const clays = [
    0x493126, 0x9c6e48, 0xc98c50, 0x865034, 0xc88b52, 0x703c28, 0xbe8145, 0xa04e2c, 0x9a6542, 0x734838,
  ]
  const bricks = [0x66544a, 0x625753, 0x857464, 0x493f37, 0x94492f]
  box(0x352721, 0, -5.1, -1.06, 32, 9.8, 2)
  const strata: T.BufferGeometry[] = []
  for (let j = 0; j < 49; j++) {
    const y = (x: number, i: number) =>
      -0.21 -
      i * 0.158 +
      (0.088 * Math.sin(x * 1.4 + i * 0.36) + 0.044 * Math.sin(x * 5 + i * 0.61)) * Math.min(1, i)
    const depth = rnd() * 0.094
    const bed = grid(90, 3, (u, t) => {
      const x = (u - 0.5) * 24
      return [x, mix(y(x, j + 1) - 0.078, y(x, j), t), depth + 0.062 * Math.sin(6 * x) + rnd() * 0.073]
    })
    const tint = new T.Color(j % 5 === 1 ? pick(clays) : clays[Math.min(9, Math.floor(j / 3))])
    const colors = new Float32Array(bed.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i)
    bed.setAttribute('color', new T.BufferAttribute(colors, 3))
    strata.push(bed)
  }
  s.solid(mergeGeometries(strata), 0xffffff).material.vertexColors = true
  for (let i = 0; i < (s.low ? 550 : 1480); i++) {
    const x = (rnd() - 0.5) * 17,
      y = -0.31 - rnd() * 6.15
    const size = 0.013 + 0.22 * rnd() ** 4
    stone(
      pick([...bricks, ...clays]),
      x,
      y,
      0.08 + 0.062 * Math.sin(6 * x) + rnd() * 0.124,
      size * 1.9,
      size * 0.6,
      size,
      rnd() * 0.6,
      rnd(),
      rnd() * 0.47 - 0.23,
    )
  }
  for (const [y, z] of [
    [-1.64, 0.61],
    [-4.66, 1.66],
    [-6.22, 2.23],
  ]) {
    for (let j = -16; j <= 16; j++) {
      if (y > -2 && Math.abs(j - 2) < 4) continue
      const x = j * 0.45
      for (let k = 0; k < 3; k++) {
        box(
          pick(bricks),
          x + (k % 2) * 0.19,
          y - 0.08 - 0.167 * k,
          z * 0.43,
          0.442,
          0.161,
          z + 0.13,
          0.02 * rnd(),
          rnd() * 0.04,
          0.037 * rnd(),
        )
      }
      for (let i = 0; i < 7; i++)
        stone(pick(bricks), x + rnd() * 0.43, y + 0.01, rnd() * z * 0.8, 0.17, 0.1, 0.15, rnd(), rnd())
      shadow(x, y, z * 0.25, 1, z * 1.7)
    }
  }
  for (let j = -17; j < 17; j++) {
    const x = j * 0.349,
      h = Math.floor(1 + (Math.sin(x * 2.6) + 1) * 3 + rnd() * 2)
    for (let k = 0; k < h; k++)
      box(
        pick(bricks),
        x + 0.164 * (k % 2),
        -4.6 + k * 0.13,
        0.39,
        0.337,
        0.125,
        0.42,
        rnd() * 0.06,
        0,
        0.045 * rnd(),
      )
  }
  for (let i = 0; i < 68; i++) {
    const x = rnd() * 11 - 5.5
    if (siege || Math.abs(x) < 0.94) continue
    box(
      pick(bricks),
      x,
      -4.57 + rnd() * 0.16,
      0.7 + rnd() * 0.69,
      0.324,
      0.128,
      0.19,
      rnd(),
      rnd() * 3,
      rnd(),
    )
  }
  if (siege) {
    // Break the line of paving with dividers between adjacent exhibits.
    for (const x of [1.25, 3.42, 4.69, 5.86]) {
      box(ink, x, -4.56, 0.87, 0.084, 0.12, 1.65)
      box(gold, x, -4.49, 0.87, 0.014, 0.024, 1.65)
    }
    // A comparative display of finds. The spacing carries no geographic meaning.
    for (let j = 0; j < 38; j++)
      stone(pick(bricks), 4.78 + rnd() * 0.94, -4.52, 0.5 + rnd(), 0.31, 0.18, 0.29, rnd(), rnd())
    porcelain(s, 2.7, -4.49, 1.1, 0.33)
    porcelain(s, 2.13, -4.51, 0.75, 0.19)
    // Vessel on its side with a section of the fill exposed through the mouth.
    const profile = [
      [0, 0],
      [0.2, 0],
      [0.23, 0.07],
      [0.36, 0.28],
      [0.4, 0.53],
      [0.36, 0.69],
      [0.29, 0.75],
      [0.3, 0.81],
      [0.33, 0.83],
      [0.33, 0.87],
      [0.262, 0.87],
      [0.25, 0.79],
      [0.29, 0.68],
      [0.32, 0.5],
      [0.23, 0.23],
      [0, 0.12],
    ]
    s.stamp(
      new T.LatheGeometry(
        profile.map(([x, y]) => new T.Vector2(x, y)),
        36,
      ),
      0xb5673c,
      -0.13,
      -4.18,
      0.56,
      1,
      1,
      1,
      1.58,
      0.32,
    )
    for (const d of [0.3, 0.52, 0.81, 0.88]) {
      const r = d < 0.7 ? (d < 0.4 ? 0.75 : 0.8) : 0.62
      s.hoop(
        d === 0.88 ? 0xda9058 : 0x693c2b,
        -0.13 + 0.316 * d,
        -4.18,
        0.56 + d * 0.95,
        r,
        r,
        0.61,
        0,
        0.32,
      )
    }
    for (let j = 0; j < 13; j++) {
      const y = (j - 6) * 0.04
      const w = 2 * Math.sqrt(0.266 ** 2 - y * y)
      box(pick(clays), 0.132, -4.18 + y, 1.35 + rnd() * 0.01, w, 0.044, 0.064, 0, 0.32)
    }
    shadow(0, -4.56, 1.04, 1.62, 1.65)
    box(wood, 4.1, -4.28, 1.03, 0.94, 0.51, 0.074, -0.41, 0.15, 0.14)
    for (let j = 0; j < 4; j++)
      box(0x9d6740, 4.06, -4.44 + j * 0.11, 1.16 - j * 0.045, 0.86, 0.016, 0.018, 0, 0.15, 0.14)
    for (let j = 0; j < 33; j++) {
      const x = 6.07 + rnd() * 0.8,
        z = 0.8 + rnd() * 0.51
      s.hoop(
        pick([0x6e7c58, 0x967349, 0xb7924b]),
        x,
        -4.48 + rnd() * 0.1,
        z,
        0.146,
        0.146,
        0.79,
        1.26 + rnd() * 0.4,
      )
    }
    return
  }
  porcelain(s, 0.26, -4.576, 1.1, 0.29)
  porcelain(s, -0.32, -4.57, 0.88, 0.19)
  s.post(0x977041, -0.61, -4.46, 1.18, 0.28, 0.22, 0.28)
  s.hoop(gold, -0.61, -4.345, 1.18, 0.29, 0.29, 0.4, Math.PI / 2)
}

export function kaifeng(id: string, low: boolean) {
  const s = workshop(low, 0xffdfaa, 0.045, 11)
  const { scene, camera, dispose, look } = s
  s.sun.position.set(-3.9, 9, -12)
  if (id !== 'siege') lane(s)
  section(s, id === 'siege')
  s.flush()
  const light = new T.PointLight(0xffca87, 0, 10)
  light.position.set(-1.75, -2.85, 2.38)
  scene.add(light)
  const siege = id === 'siege'
  // The masonry is a separate vignette above the cut, never a surveyed site.
  let cut: T.Mesh | undefined
  let flood: ReturnType<Studio['water']> | undefined
  if (siege) {
    flood = s.water(0xbb8448, 96, 16)
    flood.surface.position.z = -8
    cut = s.solid(new T.BoxGeometry(96, 1, 3.6), 0x8f592d)
    s.box(ink, 0, -0.08, -4, 96, 0.24, 8)
    // Parapet and gatehouse silhouetted against the flood haze.
    for (let k = 0; k < 2; k++) {
      const h = 3.54 + 1.69 * k
      s.box(wood, -1, h + 0.6, -4.34, 4.8 - k, 1.2, 2.8)
      for (let j = -5; j <= 5; j++) {
        s.post(red, -1 + j * 0.34, h + 0.65, -2.83, 0.135, 1.37, 0.135)
        s.box(ink, -0.83 + j * 0.34, h + 0.75, -2.89, 0.22, 0.81, 0.083)
      }
      for (let j = -24; j <= 24; j++) {
        s.rod(
          tile,
          [-1 + j * (0.147 - 0.018 * k), h + 1.19 + 0.52 * (j / 24) ** 6, -2.22],
          [-1 + j * 0.108, h + 2.15, -4.32],
          0.19,
        )
      }
    }
    // Carry the masonry through the side planes, including ultrawide
    // screens. A continuous coping closes the seams under the parapet.
    s.box(0x52473e, 0, 1.74, -4, 96, 3.5, 1.14)
    s.box(0x75614d, 0, 3.46, -3.95, 96, 0.16, 1.3)
    s.box(0x382921, -1, 3.54, -3.8, 5.02, 0.21, 2.22)
    for (let i = -42; i <= 42; i++) {
      s.box(0x665445, i * 0.6, 3.68, -3.93, 0.42, 0.57, 0.92)
      for (let j = 0; j < 14; j++)
        s.box(
          s.pick([tile, 0x655b51, 0x7e7063]),
          i * 0.6 + (j % 2) * 0.3,
          0.12 + j * 0.241,
          -3.42,
          0.591,
          0.234,
          0.15,
        )
    }
    s.flush()
  }
  function update(progress: number, aspect: number, reduced: boolean) {
    const raw = id === 'return' ? 1 - progress : progress
    const p = reduced
      ? siege
        ? raw < 0.38
          ? 0.26
          : raw < 0.57
            ? 0.465
            : raw < 0.84
              ? 0.65
              : 0.95
        : raw < 0.32
          ? 0
          : raw < 0.56
            ? 0.48
            : 0.86
      : raw
    const portrait = 1 - ease(0.45, 1.3, aspect)
    const t = ease(0.06, 0.73, p)
    const close = ease(0.56, 1, p)
    let x = -0.92 + 1.84 * ease(-0.18, 0.47, p) - 1.36 * ease(0.47, 1.07, p)
    let y = 1.72 - 5.36 * t - 0.22 * close
    let z = 5.52 - 1.8 * ease(-0.18, 0.38, p) + 1.37 * t - 1.3 * close + portrait * (0.97 * t + 0.46)
    let ty = 0.94 - 5.38 * t - 0.16 * close,
      tz = -3.8 + 4.6 * ease(0.01, 0.39, p)
    if (siege && flood && cut) {
      const down = ease(0.266, 0.38, p)
      const porcelain = ease(0.55, 0.63, p)
      const pot = ease(0.73, 0.84, p)
      flood.surface.position.y = 0.65 + 2.05 * ease(-0.04, 0.35, p)
      cut.position.set(0, flood.surface.position.y / 2 - 0.06, -1.82)
      cut.scale.y = flood.surface.position.y + 0.1
      flood.time.value = p * 13
      x = mix(-1.94 + 3.17 * p, 5.42, down) - 2.62 * porcelain - 2.4 * pot
      y = mix(5.85, -3.11, down) - 0.23 * porcelain - 0.49 * pot
      ty = mix(2.88 - 0.43 * ease(0, 0.26, p), -4.42, down) - 0.07 * porcelain + 0.25 * pot
      z =
        mix(10.28, 4.93, down) +
        portrait * (0.98 + 1.87 * down * (1 - porcelain)) -
        1.25 * porcelain -
        0.84 * ease(0.74, 1, p)
      tz = mix(-2, 0.85, down) + 0.37 * pot
      light.position.x = x - 0.35 - 1.17 * porcelain
    }
    light.intensity = siege
      ? ease(0.28, 0.38, p) * (18 - 6 * ease(0.55, 0.63, p) - 5 * ease(0.75, 1, p))
      : ease(0.22, 0.63, p) * 13
    look(aspect, [x, y, z], [siege ? x - 0.16 : 0.19, ty, tz], 48 + 9 * portrait)
  }
  const labels = (p: number): Label[] => {
    if (siege) {
      if (p < 0.266) return [{ text: 'Kaifeng · 1642', world: [-1.4, 3.82, -3] }]
      // The player positions text at the projected point itself. Keep the
      // anchors just above the finds, and remove them during camera travel.
      if (p < 0.38 || (p >= 0.55 && p < 0.63) || (p >= 0.73 && p < 0.84)) return []
      const sites: Label[] =
        p < 0.55
          ? [
              { text: 'Separate excavations', world: [5.25, -3.04, 1], priority: 3 },
              { text: 'Xinzhengmen · ~8 m trench', world: [5.25, -3.48, 1], priority: 2 },
              { text: 'Xinjiekou · plaque', world: [4.1, -3.9, 1.03] },
              { text: 'Yulongwan · coins', world: [6.47, -4.04, 1.06] },
            ]
          : p < 0.73
            ? [{ text: 'Yongning Wangfu', world: [2.7, -3.96, 1.1] }]
            : [{ text: 'Dichen Xiyuan', world: [0.13, -3.82, 1.35] }]
      return sites.filter(({ world }) => {
        const ndc = new T.Vector3(...world).project(camera)
        return Math.abs(ndc.x) < 0.97 && Math.abs(ndc.y) < 1 && Math.abs(ndc.z) < 1
      })
    }
    return id === 'street' && p >= 0.58
      ? [{ text: '1642', world: [0.24, -3.73, 1.06], priority: 10 }]
      : []
  }
  return {
    scene,
    camera,
    dispose,
    update,
    labels,
    note: siege
      ? 'Illustrative wall. Finds from five separate excavations are shown side by side. The ~8 m trench reached Song remains. Deposit thickness is distinct from burial depth.'
      : 'Composite lane and section. The arrangement of paving, sediment and porcelain is illustrative.',
  }
}

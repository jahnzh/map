import * as T from 'three'
import { type Studio, workshop, ink, wood, gold, tile, mix, ease } from './stage.ts'
import { lane } from './street.ts'

// An imagined platen press. The mechanism and surrounding room are illustrative.
function press(s: Studio) {
  const { box, rod, hoop, post, shadow } = s
  const iron = 0x283533,
    brass = 0xaf8347
  for (const z of [1.26, 1.91]) {
    box(iron, -0.91, 0.094, z, 1.42, 0.12, 0.16)
    for (const sign of [-1, 1]) {
      const x = -0.91 + sign * 0.56
      rod(iron, [x, 0.13, z], [-0.91, 0.99, z], 0.167)
      rod(tile, [x, 0.15, z], [-0.94, 0.96, z], 0.067)
    }
    box(iron, -0.86, 0.51, z, 0.93, 0.12, 0.12)
    box(iron, -0.8, 0.92, z, 1.31, 0.162, 0.14)
    rod(iron, [-1.14, 0.78, z], [-1.22, 1.7, z], 0.14)
    rod(iron, [-0.86, 0.88, z], [-0.38, 1.38, z], 0.13)
    for (const [x, y] of [
      [-0.74, 0.93],
      [-1.18, 1.39],
      [-0.36, 1.34],
    ])
      post(brass, x, y, z + 0.06, 0.09, 0.075, 0.09, 1.57)
  }
  const x = -1.22,
    y = 0.93,
    z = 2.17
  rod(tile, [x, y, 0.98], [x, y, 2.31], 0.125)
  for (let i = 0; i < 10; i++) {
    const a = i * 0.6283
    rod(iron, [x, y, z], [x + 0.62 * Math.cos(a), y + 0.62 * Math.sin(a), z], 0.046)
  }
  for (const radius of [1.23, 1.28]) hoop(iron, x, y, z, radius, radius, 2.3)
  hoop(brass, x, y, z + 0.042, 1.27, 1.27, 0.5)
  post(iron, x, y, z, 0.248, 0.18, 0.248, 1.57)
  post(brass, x, y, z + 0.115, 0.14, 0.058, 0.14, 1.57)
  box(iron, -1.1, 1.42, 1.59, 0.13, 0.91, 0.69, 0, 0, 0.15)
  box(ink, -1, 1.42, 1.59, 0.064, 0.74, 0.6, 0, 0, 0.15)
  post(iron, -1.32, 1.98, 1.59, 0.69, 0.054, 0.69, 0, 0, 0.91)
  for (let i = 0; i < 3; i++) {
    rod(
      ink,
      [-0.97 + i * 0.034, 1.74 - 0.125 * i, 1.11],
      [-0.97 + i * 0.034, 1.74 - 0.125 * i, 2.05],
      0.093,
    )
  }
  box(tile, -0.56, 1.27, 1.59, 0.151, 0.59, 0.74, 0, 0, -0.6)
  box(wood, -0.17, 1.52, 1.58, 0.57, 0.062, 0.98)
  box(ink, -0.46, 0.26, 1.6, 0.34, 0.06, 0.59, 0, 0, 0.33)
  rod(iron, [-0.48, 0.28, 1.86], [-0.73, 0.83, 2.08], 0.055)
  shadow(-0.86, 0.006, 1.54, 2.69, 2.13)
}
export function wuhan(low: boolean) {
  const s = workshop(low, 0xffe2af, 0.068, 8)
  const { scene, camera, dispose, box, rnd, pick, post, hoop, look } = s
  s.sun.position.set(-2, 4, -10)
  lane(s, true)
  press(s)
  for (let i = -9; i < 10; i++) box(wood, i * 0.32, -0.07, 4, 0.315, 0.13, 8)
  for (const sign of [-1, 1]) {
    const x = sign * 2.36
    box(0x37291f, x, 2, 3, 0.24, 4, 6)
    for (let i = 0; i < 6; i++) {
      box(wood, sign * 2.18, 1.4, i, 0.16, 2.8, 0.17)
      for (let k = 0; k < 4; k++) box(wood, sign * 2.18, 0.84 + k * 0.42, i + 0.5, 0.1, 0.067, 1)
    }
    for (let i = 0; i < 9; i++) {
      box(wood, 1.86 * sign, 1.56, 1.3 + i * 0.18, 0.71, 0.14, 0.173)
      box(0x523123, 1.86 * sign, 1.56, 1.3 + i * 0.18, 0.76, 0.092, 0.13)
      box(gold, 1.466 * sign, 1.56, 1.3 + i * 0.18, 0.024, 0.047, 0.069)
    }
    post(0x47271d, sign * 1.78, 1.83, 0.15, 0.22, 3.66, 0.22)
  }
  box(wood, 0, 2.94, 0.19, 5, 0.31, 0.36)
  for (let i = -9; i <= 9; i++) box(ink, i * 0.24, 3.49, 0.2, 0.048, 0.94, 0.078)
  for (let i = 0; i < 4; i++) box(wood, 0, 3.22 + 0.21 * i, 0.2, 4.56, 0.049, 0.12)
  box(ink, 0, 3.85, 2, 5, 0.31, 6)
  // Composing bench, type case, stacks, drinking cup.
  box(wood, 1.37, 1.02, 2.07, 1.65, 0.14, 1.72)
  for (const x of [0.68, 2]) for (const z of [1.35, 2.78]) box(wood, x, 0.51, z, 0.125, 1.02, 0.125)
  for (let i = 0; i < 31; i++)
    box(
      pick([0xe1c794, 0xa88861, 0xffe9bd]),
      1.15,
      1.098 + i * 0.009,
      1.68,
      0.64,
      0.009,
      0.74,
      0,
      rnd() * 0.074,
    )
  box(0x39251c, 1.24, 1.13, 2.47, 1.14, 0.083, 0.69)
  for (let i = 0; i < 14; i++)
    for (let j = 0; j < 7; j++) {
      if (rnd() < 0.15) continue
      box(
        pick([tile, ink, 0x938674]),
        0.72 + i * 0.08,
        1.17 + rnd() * 0.029,
        2.21 + j * 0.085,
        0.071,
        0.08,
        0.07,
      )
    }
  for (let i = 0; i < 8; i++) box(wood, 1.24, 1.202, 2.17 + i * 0.085, 1.14, 0.071, 0.011)
  post(0xecdaa5, 0.72, 1.175, 1.89, 0.14, 0.17, 0.14)
  post(ink, 0.72, 1.261, 1.89, 0.12, 0.002, 0.12)
  hoop(0xecdaa5, 0.8, 1.17, 1.89, 0.095, 0.091, 0.31)
  const { surface, time } = s.water(0x315652, 42, 56, true)
  const pages = Array.from({ length: 9 }, (_, i) => {
    const page = s.solid(new T.BoxGeometry(0.24, 0.006, 0.314), 0xf7d59d)
    return { page, x: rnd() * 0.96 - 0.34, z: i * 0.86 - 4 }
  })
  s.flush()
  const fill = new T.PointLight(0xffc07a, 5, 6)
  fill.position.set(-0.45, 2.87, 3.41)
  scene.add(fill)
  function update(progress: number, aspect: number, reduced: boolean) {
    const p = reduced ? 0.58 : progress
    const rise = ease(-0.07, 1.08, p)
    surface.position.y = 0.08 + rise * 1.16
    time.value = p * 4
    pages.forEach(({ page, x, z }, i) => {
      page.position.set(x + Math.sin(p * 7 + i) * 0.15, surface.position.y + 0.014, z + 1.55 * p)
      page.rotation.set(0.03 * Math.sin(i + p * 14), i * 0.73 + p * 0.6, 0.045 * Math.cos(p * 17 + i))
    })
    const tall = 1 - ease(0.48, 1.28, aspect)
    look(
      aspect,
      [mix(0.53, -0.29, p), 1.63 + 0.38 * rise, 4.84 + 0.72 * p + 1.89 * tall],
      [mix(-0.52, 0.16, p) - tall * 0.32, 0.96 + 0.28 * rise, 1.46],
      47 + 8 * tall,
    )
  }
  return {
    scene,
    camera,
    dispose,
    update,
    note: 'Imagined print shop, Wuhan, 1931. Flooding disrupted printing. The room, press and rising water do not depict a particular witness or measured flood level.',
  }
}

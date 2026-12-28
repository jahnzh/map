import * as T from 'three'
import { type Studio, type Label, workshop, grid, tile, ink, wood, ease, mix } from './stage.ts'

function farm(s: Studio, x: number, z: number) {
  const { box, rod, shadow } = s
  box(0xb29a72, x, 0.43, z, 1.42, 0.86, 0.91)
  for (const side of [-1, 1]) {
    box(tile, x, 0.99, z + side * 0.31, 1.7, 0.085, 0.73, side * 0.42)
    for (let j = -7; j <= 7; j++)
      rod(ink, [x + j * 0.11, 1.14, z], [x + j * 0.11, 0.87, z + side * 0.64], 0.045)
  }
  box(wood, x, 0.31, z + 0.46, 0.26, 0.62, 0.045)
  for (const sign of [-1, 1]) box(ink, x + sign * 0.43, 0.45, z + 0.46, 0.24, 0.26, 0.04)
  shadow(x, 0.008, z, 3, 2)
}

export function silt(low: boolean) {
  const s = workshop(low, 0xefca8c, 0.023, 17)
  const { scene, camera, dispose, box, stone, rnd, pick, solid, look } = s
  s.sun.position.set(-12, 14, 7)
  const seam = (x: number) => 0.105 * Math.sin(x * 1.8) + 0.049 * Math.cos(x * 4.27)
  const water = s.water(0xb17a3a, 6.32, 53)
  water.surface.position.z = -26.5
  box(0x4c332d, 0, -9.64, -0.62, 53, 17.1, 1)
  for (let i = 0; i < 27; i++) {
    const y = -1.16 - 0.34 * i
    solid(
      grid(150, 1, (u, t) => {
        const x = 55 * u - 27.5
        return [x, y - 0.51 + t * 0.51 + seam(x) + 0.14 * Math.sin(i + x * 0.68), -0.003 * i]
      }),
      pick([0x734336, 0xa95d3c, 0xa66845, 0x603a2e, 0x885538]),
    )
  }
  const soil = 0xb78154
  for (const sign of [-1, 1]) {
    box(0x8a8446, 17 * sign, -0.71, -22.02, 23, 1.4, 44)
    for (let k = 0; k < 25; k++) {
      const x = (7 + rnd() * 11) * sign,
        z = -rnd() * 25
      if (k % 4 === 0) farm(s, x, z - 1.33)
      const h = 0.5 + rnd()
      s.post(wood, x, h * 0.5, z, 0.1, h, 0.11)
      for (let j = 0; j < 6; j++)
        stone(
          pick([0x575524, 0x6a742f, 0x34462e]),
          x + rnd() * 0.5,
          h + rnd() * 0.43,
          z + rnd() * 0.39,
          0.72,
          0.84,
          0.7,
        )
      s.shadow(x, 0.005, z, 1.46, 1.17)
    }
    for (let i = 0; i < 84; i++)
      box(i % 8 === 0 ? soil : 0x99934e, sign * (6.3 + i * 0.16), 0.019, -13, 0.084, 0.033, 26)
    for (let j = 0; j < 32; j++) {
      const z = -j * 1.65
      box(0x737a44, 13 * sign, 0.032, z, 14, 0.062, 0.088)
    }
  }
  // A dashed datum at the field surface stays fixed throughout the build-up.
  for (let i = -23; i <= 23; i++) {
    box(ink, i * 0.41, 0, 0.111, 0.29, 0.066, 0.012)
    box(0xffedc1, i * 0.41, 0, 0.121, 0.27, 0.035, 0.01)
  }
  // Keep bank toes fixed. Added silt lifts the channel floor and water.
  // Crest construction follows in two distinct courses.
  const crest = (p: number) => 1.19 + 1.08 * ease(0.19, 0.44, p) + 1.12 * ease(0.56, 0.82, p)
  const bed = (p: number) => -0.91 + 1.02 * ease(0.02, 0.37, p) + 1.19 * ease(0.4, 0.88, p)
  const faces: Array<(p: number) => void> = []
  function profile(
    c: number,
    vertices: (p: number, x: number, t: number) => [number, number, number],
    cols = 80,
  ) {
    const g = grid(cols, 1, (x, t) => vertices(0, x, t))
    const mesh = solid(g, c)
    mesh.frustumCulled = false
    faces.push((p) => {
      const pos = g.attributes.position
      for (let i = 0; i <= cols; i++)
        for (let j = 0; j < 2; j++) pos.setXYZ(i + j * (cols + 1), ...vertices(p, i / cols, j))
      pos.needsUpdate = true
      g.computeVertexNormals()
    })
  }
  profile(0x9e643c, (_, u, t) => [u * 6.4 - 3.2, -1.52 + t * (0.61 + seam(u * 6.4 - 3.2)), 0.006])
  for (let k = 0; k < 8; k++) {
    profile(k % 2 ? 0xba7b3f : 0xe4ac5b, (p, u, t) => {
      const x = u * 6.4 - 3.2
      return [x, -0.91 + seam(x) + Math.min(bed(p) + 0.91, (k + t) * 0.277), 0.009]
    })
  }
  for (const sign of [-1, 1]) {
    const shape = (u: number, p: number) =>
      mix(bed(p), crest(p), ease(0, 0.32, u)) * (1 - ease(0.53, 1, u))
    for (let k = 0; k < 9; k++) {
      profile(
        k === 8 ? 0xc79351 : k % 2 ? soil : 0x996039,
        (p, u, t) => [sign * (3 + u * 3), mix(-1.5, shape(u, p), (k + t) / 9), 0.025],
        30,
      )
    }
    profile(0x998143, (p, u, t) => [sign * (3 + u * 3), shape(u, p), -54 * t], 30)
    profile(0xd5b176, (p, u, t) => [sign * (4.05 + u * 0.48), crest(p) + 0.01, -54 * t], 1)
  }
  profile(0xbb813f, (p, u, t) => [6.42 * u - 3.21, bed(p) + 1.34 * t - 0.09, 0.019])
  const wake = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshBasicMaterial(),
    low ? 75 : 150,
  )
  const streams = Array.from({ length: wake.count }, (_, i) => {
    wake.setColorAt(i, new T.Color(pick([0xe6bf7b, 0xd4a75e, 0xf8df9e])))
    return [(rnd() - 0.5) * 5.91, rnd(), 0.37 + rnd() * 0.54]
  })
  wake.frustumCulled = false
  scene.add(wake)
  const cloud = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshBasicMaterial(),
    low ? 260 : 600,
  )
  const particles = Array.from({ length: cloud.count }, (_, i) => {
    cloud.setColorAt(i, new T.Color(pick([0xffdd8f, 0x965427, 0xffca79, 0x814b27])))
    return [rnd() * 6.06 - 3.03, rnd(), rnd(), 0.009 + 0.018 * rnd()]
  })
  cloud.frustumCulled = false
  scene.add(cloud)
  s.flush()
  function update(progress: number, aspect: number, reduced: boolean) {
    const p = reduced ? (progress < 0.35 ? 0.05 : progress < 0.69 ? 0.52 : 0.98) : progress
    const flat = 1 - ease(0.5, 1.48, aspect)
    water.surface.position.y = bed(p) + 1.25
    water.time.value = p * 15
    faces.forEach((f) => f(p))
    const matrix = new T.Matrix4()
    streams.forEach(([x, u, speed], i) => {
      const t = (u + p * speed) % 1
      wake.setMatrixAt(
        i,
        matrix
          .makeScale(0.019, 0.009, 0.27 * speed)
          .setPosition(
            x + 0.081 * Math.sin(t * 28 + u * 32),
            water.surface.position.y + 0.004,
            -(1 - t) * 27 - 0.16,
          ),
      )
    })
    wake.instanceMatrix.needsUpdate = true
    particles.forEach(([x, h, speed, size], i) => {
      const height = (h + 4 - p * (1.23 + speed * 2)) % 1
      cloud.setMatrixAt(
        i,
        matrix
          .makeScale(size * 1.53, size, size)
          .setPosition(x + 0.085 * Math.sin(p * 28 + speed * 99), bed(p) + height * 1.19, 0.055),
      )
    })
    cloud.instanceMatrix.needsUpdate = true
    look(aspect, [0, 5.1 + flat * 3, 14 + flat * 15], [0, 0.22, -1], 45 + 10 * flat)
  }
  const features = (p: number): Label[] =>
    p < 0.35
      ? [{ text: 'Suspended silt', world: [0, water.surface.position.y - 0.44, 0.06] }]
      : p < 0.69
        ? [{ text: 'New sediment', world: [0, water.surface.position.y - 1.57, 0.09] }]
        : [
            { text: 'Raised dike', world: [-4.23, crest(p) + 0.2, -1.43] },
            { text: 'Riverbed', world: [0.69, water.surface.position.y - 1.41, 0.1] },
          ]
  const labels = (p: number): Label[] => [
    ...features(p),
    { text: 'Field level', world: [6.6, 0, 0.14] },
  ]
  return {
    scene,
    camera,
    dispose,
    update,
    labels,
    note: 'Lower Yellow River · schematic section. The dashed line marks field level. Vertical relief, grains and time exaggerated. No measured profile.',
  }
}

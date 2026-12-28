import * as T from 'three'
import { type XYZ, type Label, grid, workshop, mix, ease, wood, ink, red, tile } from './stage.ts'

// Looking upstream from downstream, the current runs toward +Z. Plan relationships
// follow Zheng et al. fig. 2. Scene units and flow traces are illustrative.
export function dujiangyan(low: boolean) {
  const s = workshop(low, 0xefd9aa, 0.026, 22)
  const { scene, camera, dispose, solid, look, rnd, pick, rod, box, stone, post } = s
  const water = s.water(0x1a7772, 90, 88)
  const forest = [0x213d32, 0x455833, 0x60713f, 0x2f4b3a, 0x748047]
  const rocks = [0x898775, 0x706451, 0xbaa479, 0x5a584d]
  function tree(x: number, y: number, z: number, h: number) {
    post(wood, x, y + h * 0.35, z, h * 0.09, h * 0.7, h * 0.09)
    stone(pick(forest), x, y + h * 0.8, z, h * 0.8, h * 1.16, h * 0.86, rnd() * 0.2, rnd())
  }
  function bank(sign: number, z: number) {
    const bend = Math.sin((z + 7) * 0.255)
    // Keep the narrow intake continuous between the crag and the bank.
    const cut = 0.87 * Math.exp(-(((z - 8.1) / 2.55) ** 2))
    return sign === 1 ? 5.28 + bend * 1.43 + cut + ease(7, 16, z) * 3.82 : -6.5 + bend * 0.93
  }
  for (const sign of [-1, 1]) {
    const slope = (d: number, z: number): XYZ => {
      const ravine =
        0.55 +
        0.18 * Math.sin(d * 0.98 + z * 0.73) +
        0.16 * Math.sin(d + z * 0.23) +
        0.11 * Math.sin(z * 1.32)
      const hill = sign === 1 ? 6.2 - 5.51 * ease(6, 14, z) : 5 - 4.25 * ease(-12, 1, z)
      const h = -0.31 + ease(0, 1, d) * 0.83 + hill * ravine * ease(0.46, 6, d)
      return [bank(sign, z) + sign * d, h, z]
    }
    solid(
      grid(62, 145, (u, t) => slope(u * 30, t * 58 - 36)),
      0x59653d,
    )
    for (let i = 0; i < (low ? 350 : 820); i++) {
      const z = rnd() * 33 - 21,
        d = rnd() ** 2 * 13
      const [x, y] = slope(d, z)
      if (d < 1.25)
        stone(pick(rocks), x, y, z, 0.48 + rnd() * 0.4, 0.38 + rnd() * 0.65, 0.69, rnd(), rnd(), rnd())
      else tree(x, y, z, 0.51 + rnd() * 0.85)
    }
  }
  // A long shoal faced in stone. The tapered, slightly curved tip divides flow.
  const flank = (t: number, sign: number): XYZ => [
    0.1 + 1.17 * Math.sin(3.24 * t) + sign * (0.09 + 1.63 * Math.sin(1.91 * t)),
    0.59,
    -6.6 + t * 9.51,
  ]
  const rim = (u: number, t: number): XYZ => {
    const [x, y, z] = flank(t, 2 * u - 1)
    return [x, y - 1.21 * Math.pow(Math.abs(u * 2 - 1), 6) - 0.7 * (1 - ease(0, 0.054, t)), z]
  }
  solid(grid(32, 63, rim), 0xb9a16d)
  for (let i = 0; i < 280; i++) {
    const [x, y, z] = rim(rnd() > 0.5 ? 0.061 : 0.939, rnd())
    stone(pick(rocks), x, y, z, 0.34, 0.52, 0.32, rnd(), rnd())
  }
  for (let j = 0; j < 34; j++) {
    const [x, y, z] = rim(0.2 + 0.6 * rnd(), 0.22 + rnd() * 0.75)
    tree(x, y, z, 0.39 + rnd() * 0.5)
  }
  for (const sign of [-1, 1]) {
    for (let j = 1; j < 40; j++)
      rod(0xd2b780, rim(0.5 + sign * 0.328, j / 40), rim(0.5 + sign * 0.328, (j + 1) / 40), 0.107)
  }
  box(0x847154, 0.21, 0.1, 2.88, 3.29, 0.84, 0.29)
  const sillHeight = 0.085
  // Low overflow sill connecting the end of the divider to the isolated rock.
  for (let i = 0; i < 24; i++) {
    const t = i / 23
    box(pick(rocks), 1.83 + 0.96 * t, sillHeight - 0.41 / 2, 2.86 + 2.81 * t, 0.39, 0.41, 0.142, 0, 0.3)
  }
  const crag = (u: number, t: number): XYZ => {
    const a = u * Math.PI * 2,
      d = 1.02 + 0.08 * Math.sin(a * 7) + 0.061 * Math.cos(a * 4)
    return [2.61 + Math.cos(a) * d * t * 1.56, 1.91 - 2.4 * t ** 4, 7.84 + Math.sin(a) * d * t * 2.29]
  }
  solid(grid(48, 9, crag), 0x756745)
  for (let i = 0; i < 92; i++) {
    const [x, y, z] = crag(rnd(), 0.45 + 0.55 * rnd())
    if (y < 1) stone(pick(rocks), x, y, z, 0.53, 1, 0.55, rnd(), rnd())
    else tree(x, y, z, 0.39 + rnd() * 0.45)
  }
  // An architectural scale cue on the rock, with a flared tiled roof.
  for (const x of [2.26, 2.94]) for (const z of [7.5, 8.18]) post(red, x, 2.24, z, 0.076, 0.88, 0.076)
  box(ink, 2.6, 2.68, 7.84, 1, 0.15, 1)
  for (let i = 0; i < 4; i++) {
    const corner = (u: number) => 0.78 * (Math.cos((i * Math.PI) / 2) + u * Math.sin((i * Math.PI) / 2))
    const other = (u: number) => 0.78 * (Math.sin((i * Math.PI) / 2) - u * Math.cos((i * Math.PI) / 2))
    for (let j = -9; j <= 9; j++)
      rod(
        tile,
        [2.6 + corner(j / 9), 2.68 + 0.21 * (j / 9) ** 6, 7.84 + other(j / 9)],
        [2.6, 3.29, 7.84],
        0.105,
      )
  }
  // Short streamlines use individual curved paths through the three passages.
  const whitewater = new T.InstancedMesh(new T.IcosahedronGeometry(1), new T.MeshBasicMaterial(), 90)
  const breaks = Array.from({ length: whitewater.count }, (_, i) => {
    whitewater.setColorAt(i, new T.Color(pick([0xd9efe4, 0x9fd6bd, 0x6ec4b1])))
    return [rnd(), rnd()]
  })
  whitewater.frustumCulled = false
  scene.add(whitewater)
  const count = low ? 290 : 570
  const foam = new T.InstancedMesh(new T.IcosahedronGeometry(0.5), new T.MeshBasicMaterial(), count)
  const traces = Array.from({ length: count }, (_, i) => {
    const u = 0.08 + 0.84 * rnd(),
      spill = i % 5 === 0
    const path = spill
      ? [
          [2 + u * 2, -7],
          [3.7 + u * 1.82, -2],
          [3.49 + u * 1.33, 1.82],
          [2.01 + u * 0.69, 3.12 + u * 2.22],
          [-2, 4 + u * 3],
          [-4.5, 11],
        ]
      : i % 2
        ? [
            [u * 4, -17],
            [0.28 + u * 4, -6.6],
            [2.57 + u * 3.81, -2.03],
            [2.93 + u * 3.08, 1],
            [3.6 + u * 1.74, 4],
            [4.31 + u * 0.65, 7.72],
            [3.72 + u * 1.7, 10],
            [3.4 + u * 4.6, 19],
          ]
        : [
            [-6 + u * 5, -17],
            [-6 + u * 6, -6.9],
            [-5.4 + u * 5, -1.3],
            [-6 + u * 4.47, 3],
            [-6.93 + u * 6, 7],
            [-7 + u * 6, 17],
          ]
    foam.setColorAt(
      i,
      new T.Color(
        pick(spill ? [0xe4dcaf, 0xc8ebe0, 0xd0aa68] : [0x8ed0bc, 0x51a499, 0xb0ded1, 0x40887a]),
      ),
    )
    return {
      curve: new T.CatmullRomCurve3(path.map(([x, z]) => new T.Vector3(x, 0, z))),
      phase: rnd(),
      speed: 0.75 + rnd() * 0.6,
      spill,
    }
  })
  foam.frustumCulled = false
  scene.add(foam)
  s.flush()
  // Direction marks sit on the water so the split and transverse spill also
  // read in a paused frame. Shaft endpoints are in the same plan as the foam.
  function current(name: string, x: number, z: number, dx: number, dz: number) {
    const arrow = new T.Group()
    arrow.name = name
    arrow.rotation.y = Math.atan2(dx, dz)
    arrow.position.set(x, 0, z)
    const length = Math.hypot(dx, dz)
    for (const outline of [true, false]) {
      const margin = outline ? 0.043 : 0
      const head = 0.33 + margin * 1.5
      const stem = 0.055 + margin
      const tail = -length / 2 - margin
      const tip = length / 2 + margin * 2
      const neck = length / 2 - 0.58 - margin
      const shape = new T.Shape()
      shape.moveTo(-stem, tail)
      for (const [u, v] of [
        [stem, tail],
        [stem, neck],
        [head, neck],
        [0, tip],
        [-head, neck],
        [-stem, neck],
      ])
        shape.lineTo(u, v)
      const mesh = new T.Mesh(
        new T.ShapeGeometry(shape),
        new T.MeshBasicMaterial({
          color: outline ? 0x17403b : 0xffedbf,
          side: T.DoubleSide,
        }),
      )
      mesh.rotation.x = Math.PI / 2
      mesh.position.y = outline ? 0.034 : 0.051
      arrow.add(mesh)
    }
    scene.add(arrow)
    return arrow
  }
  const inner = current('Inner River', 4.33, -1.81, 0.54, 2.57)
  const outer = current('Outer River', -2.54, -2.22, 0.1, 2.63)
  const spill = current('Feishayan', 1.43, 4.8, -2.35, 0.91)
  const intake = current('Baopingkou', 4.6, 8.27, -0.14, 1.55)
  const matrix = new T.Matrix4()
  const a = new T.Vector3(),
    b = new T.Vector3(),
    sizeVector = new T.Vector3()
  function update(progress: number, aspect: number, reduced: boolean) {
    const p = reduced
      ? progress < 0.37
        ? 0.15
        : progress < 0.57
          ? 0.46
          : progress < 0.75
            ? 0.67
            : 0.9
      : progress
    const rise = ease(0.48, 0.64, p)
    water.surface.position.y = 0.16 * rise
    water.time.value = p * 21
    for (const marker of [inner, outer, spill, intake]) marker.position.y = water.surface.position.y
    const overflow = ease(sillHeight, 0.16, water.surface.position.y)
    spill.visible = overflow > 0
    breaks.forEach(([u, h], i) => {
      const t = (h + p * 9) % 1
      const r = 0.093 * overflow * (1 - t * t)
      whitewater.setMatrixAt(
        i,
        matrix
          .makeScale(r * 1.62, r * 0.61, r)
          .setPosition(1.79 + 0.96 * u - 0.6 * t, 0.16 * rise + r * 0.36, 2.9 + 2.81 * u + t * 0.2),
      )
    })
    whitewater.instanceMatrix.needsUpdate = true
    traces.forEach(({ curve, phase, speed, spill }, i) => {
      const t = (phase + p * speed * (spill ? 2.1 : 1)) % 1
      curve.getPoint(t, a)
      curve.getPoint(Math.min(t + 0.01, 1), b).sub(a)
      const size = spill ? overflow : 1
      matrix
        .makeRotationY(Math.atan2(b.x, b.z))
        .scale(sizeVector.set(0.073, 0.034, 0.41 * speed).multiplyScalar(size))
      foam.setMatrixAt(i, matrix.setPosition(a.x, 0.018 + water.surface.position.y, a.z))
    })
    foam.instanceMatrix.needsUpdate = true
    const portrait = 1 - ease(0.52, 1.32, aspect)
    const t = ease(-0.13, 1.14, p)
    look(
      aspect,
      [
        mix(-4, 4, t),
        10.2 + 6 * portrait + 5 * Math.sin(Math.PI * t),
        mix(6.4, 14.9, t) + 2 * portrait,
      ],
      [mix(0.1, 1.86, t), 0, mix(-4.56, 6.34, t)],
      47 + portrait * 8,
    )
  }
  const labels = (p: number): Label[] =>
    p < 0.37
      ? [{ text: 'Fish Mouth', world: [0.29, 0.83, -6.34] }]
      : p < 0.57
        ? [
            { text: 'Inner · irrigation', world: [4.04, 0.19, -3.28] },
            { text: 'Outer River', world: [-2.6, 0.19, -3.72] },
          ]
        : p < 0.75
          ? [{ text: 'Feishayan · overflow', world: [2.19, 0.41, 4.4] }]
          : [{ text: 'Baopingkou · intake', world: [4.56, 0.5, 7.43] }]
  return {
    scene,
    camera,
    dispose,
    update,
    labels,
    note: 'Oblique view from downstream, looking upstream. The Min flows toward us. The Inner River on the right feeds the intake. At high water Feishayan spills toward the Outer River on the left. Terrain, channel widths and flow traces are schematic.',
  }
}

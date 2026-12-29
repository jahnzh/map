import { reservoirSwitch } from '../timeline.ts'
import * as T from 'three'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import atlas from './atlas.json'
import { earth, gorge } from './relief'
import { barge, wheat, dam, shadow } from './miniatures'
import { evidence } from './evidence'

const yellow = 0xffc34b,
  jade = 0x46eddb,
  white = 0xffefd1,
  red = 0xeb542c
const { west, old, north, canal, jialu } = atlas.routes
const mix = T.MathUtils.lerp
const ease = (x: number, a: number, b: number) => T.MathUtils.smoothstep(x, a, b)
type Label = { text: string; world: [number, number, number]; priority: number }
type Place = (x: number, y: number) => T.Vector3
type Frame = (p: number, aspect: number, reduced: boolean) => void

function stroke(
  scene: T.Scene,
  path: number[][] | number[][][],
  place: Place,
  color: number,
  width: number,
  order: number,
  overlay = false,
) {
  const paths = typeof path[0][0] === 'number' ? [path as number[][]] : (path as number[][][])
  const segments: number[] = []
  for (const line of paths) {
    const points = line.map(([x, y]) => place(x, y))
    if (!overlay) points.forEach((v) => (v.y += 0.032))
    for (let i = 1; i < points.length; i++)
      segments.push(...points[i - 1].toArray(), ...points[i].toArray())
  }
  const geometry = new LineSegmentsGeometry().setPositions(segments)
  const ends = geometry.getAttribute('instanceEnd')
  let partial = -1
  function layer(hex: number, thickness: number, n: number) {
    const material = new LineMaterial({
      color: hex,
      linewidth: thickness,
      transparent: true,
      depthWrite: false,
      depthTest: !overlay,
    })
    const line = new LineSegments2(geometry, material)
    line.renderOrder = order + n
    scene.add(line)
    return line
  }
  const edge = layer(0x161b1b, width + 3, 0),
    core = layer(color, width, 1)
  return (progress = 1, opacity = 1, scale = 1) => {
    const position = (progress * segments.length) / 6
    geometry.instanceCount = Math.ceil(position)
    // Restore the one clipped segment before any seek, including reverse seeks.
    if (partial >= 0) {
      const k = partial * 6
      ends.setXYZ(partial, segments[k + 3], segments[k + 4], segments[k + 5])
      ends.needsUpdate = true
      partial = -1
    }
    if (position % 1) {
      partial = Math.floor(position)
      const k = partial * 6,
        t = position % 1
      ends.setXYZ(
        partial,
        mix(segments[k], segments[k + 3], t),
        mix(segments[k + 1], segments[k + 4], t),
        mix(segments[k + 2], segments[k + 5], t),
      )
      ends.needsUpdate = true
    }
    edge.visible = core.visible = progress > 0 && opacity > 0.001
    edge.material.opacity = 0.68 * opacity
    core.material.opacity = opacity
    core.material.linewidth = width * scale
    edge.material.linewidth = (width + 3) * scale
  }
}

export function createShot(id: string, lowPower: boolean) {
  if (!Object.hasOwn(evidence, id)) throw new Error('Unknown map ' + id)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(39, 1, 0.005, 700)
  scene.background = new T.Color(0x081216)
  const key = new T.DirectionalLight(0xffd69b, 2.85)
  key.position.set(-4, 5, -3)
  scene.add(key, new T.HemisphereLight(0xfff2dd, 0x926144, 1.65))
  const labels: Label[] = []
  function tag(text: string, v: T.Vector3, priority = 2) {
    labels.push({ text, world: v.toArray(), priority })
  }
  function frame(v: T.Vector3, span: number, tilt: number, yaw = 0, raise = 0.085) {
    const d = span / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
    const off = new T.Vector3(
      Math.sin(yaw) * Math.sin(tilt),
      Math.cos(tilt),
      Math.cos(yaw) * Math.sin(tilt),
    )
    camera.position.copy(v).addScaledVector(off, d)
    camera.up.set(-Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), -Math.cos(yaw) * Math.cos(tilt))
    camera.lookAt(v)
    camera.rotateX(-Math.atan((raise * span) / d))
  }
  function symbol(model: T.Mesh, w: number, d: number) {
    const group = new T.Group()
    group.add(model, shadow(w, d))
    scene.add(group)
    return group
  }
  let draw: Frame
  let mask: T.Texture | undefined
  if (id === 'reservoir') {
    const { mesh, place, texture } = gorge()
    scene.add(mesh)
    mask = texture
    const wall = symbol(dam(), 0.255, 0.09)
    wall.position.copy(place(528, 337))
    wall.position.y = 0.002
    wall.rotation.y = 0.8
    draw = (p, a, reduced) => {
      // The player captions this mask (and the paired stills) independently of map pins.
      const after = p >= reservoirSwitch
      const t = reduced ? 0.45 : ease(p, 0, 0.68)
      const u = ease(t, 0.42, 0.96)
      mesh.material.uniforms.epoch.value = after ? 1 : 0
      mesh.material.uniforms.time.value = reduced ? 0 : p * 15
      wall.visible = after
      const upstream = reduced ? 0 : ease(p, 0.61, 1)
      const target = place(mix(472, 530, t) - 75 * upstream, mix(264, 310, t) - 66 * upstream)
      const tall = 1 - ease(a, 0.6, 1.45)
      frame(
        target,
        Math.min(mix(1.89, 1.27, u) - tall * 0.13, 3.28 / a),
        (0.38 + 0.27 * u - 0.24 * upstream) * (1 - 0.55 * tall),
        0.05 - 0.3 * t + 0.31 * upstream,
        0.06,
      )
      if (after && upstream < 0.27) tag('Three Gorges Dam', wall.position, 7)
      else if (!after) tag('Yangtze', place(440, 253), 5)
      // Both masks include the pixel at (465, 256) in the Earthshots image.
      if (after && upstream > 0.58) tag('Water on both dates', place(465, 256), 8)
    }
  } else {
    const globe = id === 'rivers'
    const { mesh, place } = earth(globe, lowPower)
    scene.add(mesh)
    const point = (v: number[]) => place(v[0], v[1])
    const kai = place(114.355, 34.794)
    if (globe) {
      const systems = [atlas.yellow, atlas.yangtze].map((paths, i) => {
        const color = i ? jade : yellow
        const main = stroke(scene, paths, place, color, 4.2, 4, true)
        const minor = stroke(scene, atlas.tributaries[i], place, color, 1.7, 1, true)
        return (opacity: number, s: number) => {
          main(1, opacity, s)
          minor(1, opacity * 0.8, s)
        }
      })
      draw = (p, a, reduced) => {
        const t = reduced ? 0.75 : p
        const zoom = ease(t, 0.02, 0.365),
          back = ease(t, 0.38, 0.73),
          end = ease(t, 0.77, 0.955)
        const size = Math.max(1, 1 / a)
        const span = mix(mix(4, 99 * size, zoom), Math.max(23, 34 / a), back)
        const target = kai.clone().lerp(place(104, 35), zoom).lerp(place(107, 33), back).lerp(kai, end)
        frame(
          target,
          mix(span, 5.5, end),
          0.66 - 0.47 * zoom + 0.26 * end,
          0.35 * (1 - zoom) - 0.09 * back,
          0.065,
        )
        systems.forEach((system, i) => system(i ? ease(p, 0.08, 0.24) : 1, mix(1, 0.54, zoom - back)))
        if (!reduced && (p < 0.18 || p > 0.86)) tag('Kaifeng', kai, 8)
        if (reduced || (p > 0.15 && p < 0.89)) {
          tag('Yellow River', point(atlas.yellow[3][1340]), 7)
          tag('Yangtze', point(atlas.yangtze[4][295]), 7)
        }
      }
    } else if (id === 'canal') {
      const route = stroke(scene, canal, place, white, 4.4, 5)
      const trace = stroke(scene, canal, place, 0xd19053, 2.4, 3)

      const chang = stroke(scene, atlas.yangtze[8].concat(atlas.yangtze[9].slice(1)), place, jade, 3, 1)
      const boat = symbol(barge(), 1.24, 0.44)
      draw = (p, a, reduced) => {
        const t = reduced ? (p < 0.3 ? 0.05 : p < 0.81 ? 0.56 : 1) : p
        const approach = reduced ? 0 : 1 - ease(t, 0, 0.13)
        const pull = ease(t, 0.13, 0.49),
          reach = ease(t, 0.13, 0.92)
        const k = 1 + reach * (canal.length - 2)
        const onWater = point(canal[Math.floor(k)]).lerp(point(canal[Math.ceil(k)]), k % 1)
        const scale = mix(0.28, 0.77, pull) * Math.min(1, a * 1.3)
        boat.position.copy(onWater)
        boat.position.y += 0.044
        boat.scale.setScalar(scale)
        boat.rotation.y = 0.5 + 0.52 * pull
        trace(1, 0.92, 1 + pull * 0.55)
        route(k / (canal.length - 1), 1, 1 + pull * 0.34)

        chang(1, 0.9)
        const center = onWater.clone().lerp(place(117.38, 36.05), pull * 0.94)
        center.y += scale * 0.62 * (1 - pull)
        const arrival = ease(t, 0.81, 0.97)
        const overview = pull * (1 - arrival) * ease(a, 0.72, 1.4)
        center.lerp(point(canal.at(-1)!), arrival)
        frame(
          center,
          mix(mix(0.99 + approach * 0.14, Math.max(12.5, 5.65 / a), pull), 2.6, arrival),
          mix(1.05, 0.43, pull) + 0.32 * arrival,
          -0.34 + 0.38 * pull - approach * 0.2 - 0.47 * overview,
          0.082 + 0.042 * overview,
        )
        if (!reduced && p > 0.17 && p < 0.31) tag('Yangzhou', point(canal[2]), 7)
        if (p >= 0.31 && p < (reduced ? 0.81 : 0.86)) {
          tag('Ming grain route', point(canal[29]), 7)
          tag('Linqing', point(canal[40]), 3)
          tag('Yangzhou', point(canal[2]), 3)
        }
        if (p > 0.38) tag('Tongzhou · grain for Beijing', point(canal.at(-1)!), 8)
      }
    } else if (id === 'avulsion') {
      const upstream = stroke(scene, west, place, yellow, 5, 4)
      const former = stroke(scene, old, place, yellow, 5, 4)
      const later = stroke(scene, north, place, yellow, 5, 4)
      const junction = point(old[0])
      draw = (p, a, reduced) => {
        const t = reduced ? 0.55 : p
        const shift = ease(t, 0.27, 0.87),
          pull = ease(t, 0, 0.4)
        upstream()
        former(1, 1 - 0.57 * ease(p, 0.3, 0.57))
        later(ease(p, 0.3, 0.68))
        const target = point(old[15])
          .lerp(place(116.45, 35.67), pull)
          .lerp(point(north[25]), 0.42 * shift)
        frame(
          target,
          mix(Math.max(4.8, 6.5 / a), Math.max(8.8, 7.2 / a), pull),
          0.62 - 0.24 * pull,
          0.21 - 0.33 * shift,
          0.085 + 0.06 * ease(a, 0.72, 1.4),
        )
        tag('1855 · Tongwaxiang', junction, 7)
        tag('Before 1855', point(old[21]), p < 0.5 ? 8 : 3)
        if (p > 0.57) tag('By 1900 · Bohai', point(north.at(-1)!), 9)
        if (p >= 0.69) tag('Shandong', point(north[25]), 5)
        if (p < 0.4) tag('Yellow Sea', point(old.at(-1)!), 3)
      }
    } else {
      const split = west.findIndex((v) => v[0] === jialu[0][0] && v[1] === jialu[0][1])
      const trunk = stroke(scene, west.slice(0, split + 1), place, yellow, 5, 4)
      const main = stroke(scene, west.slice(split).concat(north.slice(1)), place, yellow, 4.6, 4)
      const diverted = stroke(scene, jialu, place, yellow, 4.8, 5)
      const scar = stroke(scene, jialu, place, red, 9, 2)
      const field = symbol(wheat(lowPower), 0.94, 0.54)
      const breach = point(jialu[0])
      field.position.copy(point(jialu[4]))
      field.position.y += 0.034
      field.rotation.y = -0.35
      draw = (p, a, reduced) => {
        const t = reduced ? (p < 0.25 ? 0 : p < 0.85 ? 0.56 : 1) : p
        const approach = reduced ? 0 : 1 - ease(t, 0, 0.24)
        const landscape = ease(a, 0.72, 1.4)
        const pull = ease(t, 0.33, 0.54),
          turn = ease(t, 0.85, 0.98),
          restore = p >= 0.85 ? 1 : 0
        const flood = ease(p, 0.25, 0.61)
        trunk()
        main(1, 1 - 0.69 * ease(p, 0.25, 0.44) * (1 - restore))
        diverted(flood, 1 - 0.85 * restore)
        scar(flood, 0.67 * (1 - restore))
        field.scale.setScalar(0.38 + 0.22 * pull)
        field.visible = t < 0.39
        const target = field.position
          .clone()
          .lerp(place(115, 33.94 - 0.28 * landscape), pull)
          .lerp(place(115.76 - 0.68 * (1 - ease(a, 0.65, 1.25)), 35.58), turn)
        target.y += 0.07 * (1 - pull)
        frame(
          target,
          mix(0.59 * Math.max(1, 1.02 / a), Math.max(4.1 + landscape * 2.25, 3.54 / a), pull) +
            turn * Math.max(1.2, 2.18 / a),
          1.1 - 0.61 * pull + 0.12 * approach + 0.11 * landscape * pull * (1 - turn),
          (0.32 - 0.12 * ease(t, 0.54, 0.85)) * pull - 0.41 * turn - 0.31 * approach,
          0.09 + 0.055 * landscape * pull * (1 - turn),
        )
        if (p > 0.35) tag(p >= 0.85 ? '1947 · Return' : 'June 1938 · Huayuankou', breach, 9)
        if (p > 0.44 && p < 0.84) tag('Jialu', point(jialu[11]), 5)
        if (p > 0.56 && p < 0.85) tag('Toward the Huai', point(jialu.at(-1)!), 6)
        if (p > 0.85) tag('Yellow River', point(north[29]), 6)
      }
    }
  }
  return {
    scene,
    camera,
    ...evidence[id as keyof typeof evidence],
    labels: (_p: number) => labels.slice(),
    update(p: number, aspect: number, reduced: boolean) {
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      labels.length = 0
      draw(p, aspect, reduced)
      camera.updateMatrixWorld()
      // Leave a safe margin during fast pans. The player handles collisions.
      for (let i = labels.length - 1; i >= 0; i--) {
        const { world, text } = labels[i]
        const v = new T.Vector3(...world).project(camera)
        const margin = aspect < 1 ? Math.min(0.48, 0.06 + text.length * 0.02) : 0.12
        if (Math.abs(v.x) > 1 - margin || v.y > 0.74 || v.y < -0.49 || v.z > 1 || v.z < -1) {
          labels.splice(i, 1)
        }
      }
    },
    dispose() {
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh) {
          obj.geometry.dispose()
          obj.material.dispose()
        }
      })
      mask?.dispose()
      scene.clear()
    },
  }
}

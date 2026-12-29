// Browser capture recipe, run in a local Vite harness. Coordinates on the
// plate are typographic choices. Each leader starts on a projected map pin.
import { Vector3 } from 'three'

export const frames = {
  'rivers-cue1': [.73, .99, 0, [
    ['Yellow River', 'Yellow River', 350, 115],
    ['Kaifeng', 'Kaifeng', 883, 215],
    ['Yangtze', 'Yangtze', 665, 432],
  ]],
  'rivers-cue2': [.37, 1.02, 0, [
    ['Yellow River', 'Yellow River', 789, 166],
    ['Yangtze', 'Yangtze', 220, 365],
  ]],
  'rivers-cue3': [.93, 1, 0, [['Kaifeng', 'Kaifeng', 610, 382]]],
  'canal-cue2': [.59, 1.35, 95, [
    ['Tongzhou', 'Tongzhou · grain for Beijing', 682, 104],
    ['Linqing', 'Linqing', 205, 258],
    ['Ming', 'Grand Canal', 728, 263],
    ['Yangzhou', 'Yangzhou', 494, 492],
  ]],
  'canal-cue3': [.985, .91, 14, [['Tongzhou', 'Tongzhou · grain for Beijing', 410, 405]]],
  'avulsion-cue1': [.1, 1.1, 33, [
    ['1855', 'Tongwaxiang', 302, 98],
    ['Before', 'Before 1855', 452, 383],
    ['Yellow Sea', 'Yellow Sea', 803, 294],
  ]],
  'avulsion-cue2': [.71, 1.21, 57, [
    ['1855', '1855 · Tongwaxiang', 240, 251],
    ['Before', 'Old course', 728, 322],
    ['By 1900', 'Bohai · by 1900', 375, 119],
  ]],
  'avulsion-cue3': [.95, 1.48, 120, [
    ['By 1900', 'Bohai · by 1900', 385, 126],
    ['Shandong', 'Shandong', 737, 287],
    ['1855', 'Tongwaxiang', 214, 350],
  ]],
  'breach-cue1': [.65, .96, 96, [['June', 'Huayuankou', 263, 311]]],
  'breach-cue2': [.285, 1, 0, []],
  'breach-cue3': [.72, 1.3, 99, [
    ['June', '1938 · Huayuankou', 231, 110],
    ['Jialu', 'Jialu', 648, 221],
    ['Toward', 'Toward the Huai', 368, 430],
  ]],
  'breach-cue4': [.985, 1.12, 45, [
    ['1947', '1947 · Return', 245, 286],
    ['Yellow', 'Yellow River', 739, 157],
  ]],
}

export function stillPins(shot, name, aspect) {
  const [p] = frames[name]
  // The animated overview hides the city label. Take its world position
  // from the opening close-up, then project it with the overview camera.
  const extra = []
  if (name === 'rivers-cue1') {
    shot.update(0, aspect, false)
    extra.push(...shot.labels(0).filter(pin => pin.text === 'Kaifeng'))
  }
  shot.update(p, aspect, false)
  return [...shot.labels(p), ...extra]
}

export function paintStill(renderer, shot, name) {
  const [, zoom, shift, labels] = frames[name]
  const { scene, camera } = shot
  const w = 1200, h = 750
  renderer.setSize(w, h)
  const pins = stillPins(shot, name, w / h)
  // Keep a regional view for the completed journey and pre-cut course.
  if (name === 'canal-cue2' || name === 'breach-cue1') {
    const framing = camera.clone()
    shot.update(name === 'canal-cue2' ? 1 : 0, w / h, false)
    camera.copy(framing)
    if (name === 'breach-cue1') {
      for (const obj of scene.children) if (obj.isGroup) obj.visible = false
    }
  }
  camera.zoom = zoom
  camera.setViewOffset(1000, 625, 0, -shift, 1000, 625)
  camera.updateProjectionMatrix()
  scene.traverse(obj => {
    if (obj.isLineSegments2) obj.material.linewidth *= name.startsWith('canal') ? 1.65 : 2
  })
  renderer.render(scene, camera)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.drawImage(renderer.domElement, 0, 0)
  ctx.scale(w / 1000, h / 625)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 33px "DejaVu Sans", sans-serif'
  for (const [prefix, text, x, y] of labels) {
    const pin = pins.find(l => l.text.startsWith(prefix))
    if (!pin) throw Error('Missing pin ' + prefix)
    const pos = new Vector3(...pin.world).project(camera)
    const u = (1 + pos.x) * 500, v = (1 - pos.y) * 312.5
    const width = ctx.measureText(text).width + 35
    const ink = '#0b1c1e', cream = '#fff4da'
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.strokeStyle = ink
    ctx.lineWidth = 6
    ctx.stroke()
    ctx.strokeStyle = cream
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(u, v, 7, 0, 2 * Math.PI)
    ctx.fillStyle = cream
    ctx.fill()
    ctx.strokeStyle = ink
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(x-width/2, y-29, width, 58, 8)
    ctx.fillStyle = ink
    ctx.fill()
    ctx.fillStyle = cream
    ctx.fillText(text, x, y+2)
  }
  return canvas
}

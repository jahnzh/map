// Run with node pipelines/kaifeng-maps/test_shots.mjs from the repo root.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { Vector3 } from 'three'
import { reservoirStill } from './reservoir_still.mjs'

function observation(shot, after) {
  const surface = shot.scene.children.find(obj => obj.material?.uniforms?.epoch)
  const dam = shot.scene.children.find(obj => obj.isGroup)
  const { epoch, time, water } = surface.material.uniforms
  assert.equal(epoch.value, Number(after))
  assert.equal(dam.visible, after)
  return { time: time.value, pixels: water.value.image.data }
}

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})

try {
  const { createShot } = await vite.ssrLoadModule('/src/specials/beneath-kaifeng/maps/index.ts')
  for (const id of ['rivers', 'canal', 'avulsion', 'breach', 'reservoir']) {
    for (const low of [false, true]) {
      const shot = createShot(id, low)
      assert.ok(shot.sources.every(s => s.title && s.credit && new URL(s.url).protocol === 'https:'))
      assert.ok(shot.note.length)
      if (id === 'reservoir' && !low) {
        const cameras = []
        for (const year of [2013, 1993, 2013]) {
          reservoirStill(shot, year)
          const { time, pixels } = observation(shot, year === 2013)
          cameras.push([shot.camera.matrixWorld.toArray(), shot.camera.projectionMatrix.toArray(), time])
          const channel = Number(year === 2013)
          let count = 0
          for (let i = channel; i < pixels.length; i += 4) count += pixels[i] / 255
          assert.equal(count, year === 2013 ? 10618 : 5648)
        }
        assert.deepEqual(cameras[0], cameras[1])
        assert.deepEqual(cameras[1], cameras[2])
      }
      for (const aspect of [16/9, 390/844, 320/844]) {
        for (const reduced of [false, true]) {
          function read(p) {
            shot.update(p, aspect, reduced)
            shot.scene.updateMatrixWorld()
            const labels = shot.labels(p)
            if (id === 'reservoir') {
              observation(shot, p >= 8/25)
              // Player captions persist independently of geographic labels.
              assert.ok(!labels.some(l => /1993|2003|2013/.test(l.text)))
            }
            if (id === 'breach' && p >= .8) {
              const pins = labels.filter(l => /1938|1947/.test(l.text))
              assert.deepEqual(pins.map(l => l.text), [p >= 21.25/25 ? '1947 · Return' : 'June 1938 · Huayuankou'])
            }
            for (const l of labels) {
              const v = new Vector3(...l.world).project(shot.camera)
              assert.ok(v.toArray().every(Number.isFinite))
              assert.ok(Math.abs(v.x) <= .88 && Math.abs(v.y) <= .74)
            }
            const objects = []
            shot.scene.traverse(obj => {
              const g = obj.geometry
              objects.push([obj.visible, obj.matrixWorld.toArray(), g?.instanceCount,
                g?.getAttribute('instanceEnd')?.data.array.slice(), obj.material?.opacity,
                obj.material?.uniforms?.epoch?.value])
            })
            return [shot.camera.matrixWorld.toArray(), labels, objects]
          }
          const reference = read(.473)
          for (const p of [1, 0, .319999, .32, .38, .64, .849999, .85, .91, .935, .88, .1]) read(p)
          assert.deepEqual(read(.473), reference)
        }
      }
      shot.dispose()
      assert.equal(shot.scene.children.length, 0)
    }
    console.log(id, 'passed')
  }
} finally {
  await vite.close()
}

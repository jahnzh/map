// Run with node pipelines/kaifeng-maps/test_shots.mjs from the repo root.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import { frames, stillPins } from './cue_stills.mjs'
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
  const { stillOverrides, stillDescriptions } = await vite.ssrLoadModule('/src/specials/beneath-kaifeng/maps/stills.ts')
  for (const [id, count] of Object.entries({rivers:3,canal:3,avulsion:3,breach:4,reservoir:4})) {
    assert.equal(stillOverrides[id].length, count)
    assert.equal(stillDescriptions[id].length, count)
    for (const [i, name] of stillOverrides[id].entries()) {
      const bytes = readFileSync('public/beneath-kaifeng/stills/' + name)
      assert.equal(bytes.subarray(8,16).toString(), 'WEBPVP8 ')
      if (name.includes('-cue')) {
        assert.equal(name, id + '-cue' + (i + 1) + '.webp')
        assert.ok(frames[name.slice(0,-5)])
        assert.equal(bytes.readUInt16LE(26), 1200)
        assert.equal(bytes.readUInt16LE(28), 750)
        assert.ok(bytes.length < 200000)
      }
    }
    for (const low of [false, true]) {
      const shot = createShot(id, low)
      assert.ok(shot.sources.every(s => s.title && s.credit && new URL(s.url).protocol === 'https:'))
      assert.ok(shot.note.length)
      if (id === 'rivers' && !low) {
        const name = 'rivers-cue1'
        const pins = stillPins(shot, name, 1.6)
        const city = pins.find(pin => pin.text === 'Kaifeng')
        assert.ok(city && frames[name][3].some(([key]) => key === city.text))
        assert.match(stillDescriptions.rivers[0], /Kaifeng/)
        const point = new Vector3(...city.world).project(shot.camera)
        assert.ok(Math.abs(point.x) < .88 && Math.abs(point.y) < .74)
        shot.update(.93, 1.6, false)
        assert.deepEqual(city.world, shot.labels(.93).find(pin => pin.text === 'Kaifeng').world)
      }
      if (id === 'reservoir' && !low) {
        const cameras = []
        for (const year of [2013, 1993, 2013]) {
          reservoirStill(shot, year)
          const { time, pixels } = observation(shot, year === 2013)
          cameras.push([shot.camera.matrixWorld.toArray(), shot.camera.projectionMatrix.toArray(), time])
          const overlapPin = ((256-100)*500+465-200)*4
          assert.deepEqual([...pixels.slice(overlapPin, overlapPin+2)], [255,255])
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
              observation(shot, p >= .32)
              // Player captions persist independently of geographic labels.
              assert.ok(!labels.some(l => /1993|2003|2013/.test(l.text)))
            }
            if (id === 'canal' && p === 13/22) {
              assert.ok(labels.some(l => /Tongzhou.*Beijing/.test(l.text)))
              assert.ok(labels.some(l => l.text === 'Yangzhou'))
            }
            if (id === 'breach' && p >= .61 && p < .85 && aspect >= 1.5) {
              const tip = labels.find(l => l.text === 'Toward the Huai')
              const pos = new Vector3(...tip.world).project(shot.camera)
              assert.ok((1-pos.y)/2 < .57, 'Diversion must stay above desktop captions')
            }
            if (id === 'breach' && p >= .8) {
              const pins = labels.filter(l => /1938|1947/.test(l.text))
              assert.deepEqual(pins.map(l => l.text), [p >= .85 ? '1947 · Return' : 'June 1938 · Huayuankou'])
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
          for (const p of [1, 0, .319999, .32, .38, 13/22, .61, .64, .72, .8496, .849999, .85, .91, .935, .88, .1]) read(p)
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

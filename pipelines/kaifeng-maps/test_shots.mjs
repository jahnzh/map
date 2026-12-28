// Run with node pipelines/kaifeng-maps/test_shots.mjs from the repo root.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { Vector3 } from 'three'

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
      for (const aspect of [16/9, 390/844]) {
        for (const reduced of [false, true]) {
          function read(p) {
            shot.update(p, aspect, reduced)
            shot.scene.updateMatrixWorld()
            const labels = shot.labels(p)
            if (id === 'reservoir') assert.ok(labels.some(l => l.text.includes('Sep')))
            for (const l of labels) {
              const v = new Vector3(...l.world).project(shot.camera)
              assert.ok(v.toArray().every(Number.isFinite))
              assert.ok(Math.abs(v.x) <= .88 && Math.abs(v.y) <= .74)
              if (id === 'reservoir' && l.text.includes('Sep')) {
                assert.ok(Math.abs(v.x) < .72 && Math.abs(v.y) < .72)
                assert.match(l.text, p < .32 ? /1993/ : /2013/)
              }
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
          for (const p of [1, 0, .31, .32, .38, .64, .91, .88, .1]) read(p)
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

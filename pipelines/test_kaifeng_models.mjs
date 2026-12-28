import test from 'node:test'
import assert from 'node:assert/strict'
import { createShot } from '../src/specials/beneath-kaifeng/models/index.ts'

const ids = ['street', 'siege', 'silt', 'dujiangyan', 'wuhan', 'return']

function snapshot(shot, p, aspect, reduced) {
  shot.update(p, aspect, reduced)
  shot.scene.updateMatrixWorld()
  const state = [...shot.camera.matrixWorld.elements, ...shot.camera.projectionMatrix.elements]
  shot.scene.traverse((node) => {
    state.push(...node.matrixWorld.elements)
    if (node.instanceMatrix) {
      const matrices = node.instanceMatrix.array
      state.push(...matrices.slice(0, 16), ...matrices.slice(-16))
    }
    if (node.geometry) {
      const positions = node.geometry.attributes.position.array
      state.push(...positions.slice(0, 6), ...positions.slice(-6))
    }
  })
  assert(state.every(Number.isFinite))
  return state
}

for (const id of ids)
  test(id + ' seeks deterministically and releases its scene', () => {
    for (const low of [true, false]) {
      const shot = createShot(id, low)
      const a = snapshot(shot, 0.62, 16 / 9, false)
      snapshot(shot, 1, 9 / 19.5, true)
      snapshot(shot, 0, 1, false)
      assert.deepEqual(snapshot(shot, 0.62, 16 / 9, false), a)
      shot.dispose()
      assert.equal(shot.scene.children.length, 0)
    }
  })

test('the opening and return follow the same path in opposite directions', () => {
  const opening = createShot('street', false)
  const ending = createShot('return', false)
  for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    for (const aspect of [16 / 9, 9 / 19.5]) {
      assert.deepEqual(snapshot(opening, p, aspect, false), snapshot(ending, 1 - p, aspect, false))
    }
  }
  opening.dispose()
  ending.dispose()
})

test('site names, excavation depths, and dates track the story cues', () => {
  const street = createShot('street', true)
  assert.deepEqual(street.labels(0.579), [])
  assert.equal(street.labels(0.58)[0].text, '1642')
  street.dispose()
  const siege = createShot('siege', true)
  const group = siege.labels(0.46).map((label) => label.text)
  assert.deepEqual(group, ['Xinzhengmen · ~8 m trench', 'Xinjiekou · plaque', 'Yulongwan · coins'])
  assert.equal(siege.labels(0.57)[0].text, 'Yongning Wangfu')
  assert.equal(siege.labels(0.84)[0].text, 'Dichen Xiyuan')
  siege.dispose()
})

test('label anchors stay in frame including during camera travel', () => {
  for (const id of ['street', 'silt', 'siege', 'dujiangyan']) {
    const shot = createShot(id, true)
    for (const aspect of [16 / 9, 9 / 19.5])
      for (const reduced of [true, false]) {
        for (let frame = 0; frame <= 100; frame++) {
          const p = frame / 100
          shot.update(p, aspect, reduced)
          for (const label of shot.labels(p)) {
            const point = shot.camera.position
              .clone()
              .set(...label.world)
              .project(shot.camera)
            assert(
              Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1,
              id + ' ' + label.text + ' ' + p + ' ' + aspect,
            )
          }
        }
      }
    shot.dispose()
  }
})

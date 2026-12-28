import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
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
  siege.update(0.46, 16 / 9, false)
  const group = siege.labels(0.46).map((label) => label.text)
  assert.deepEqual(group, [
    'Separate excavations',
    'Xinzhengmen · ~8 m trench',
    'Xinjiekou · plaque',
    'Yulongwan · coins',
  ])
  siege.update(0.56, 16 / 9, false)
  assert.deepEqual(siege.labels(0.56), [])
  siege.update(0.64, 16 / 9, false)
  assert.equal(siege.labels(0.64)[0].text, 'Yongning Wangfu')
  siege.update(0.84, 16 / 9, false)
  assert.equal(siege.labels(0.84)[0].text, 'Dichen Xiyuan')
  siege.dispose()
})

test('the camera holds on the comparison and each label stays over the same physical find', () => {
  // x, y and z of the cobbles, wooden plaque, coin group, bowl and vessel mouth.
  const finds = new Map([
    ['Xinzhengmen', [5.25, -4.52, 1]],
    ['Xinjiekou', [4.1, -4.28, 1.03]],
    ['Yulongwan', [6.47, -4.43, 1.06]],
    ['Yongning Wangfu', [2.7, -4.49, 1.1]],
    ['Dichen Xiyuan', [0.13, -4.18, 1.35]],
  ])
  const shot = createShot('siege', true)
  for (const aspect of [16 / 9, 9 / 19.5])
    for (const reduced of [true, false]) {
      let start
      const seen = new Set()
      for (const p of [0.38, 0.56, 0.91, 0.645, 0.42, 0.549, 0.79, 0.61, 0.46, 0.85, 0.71]) {
        shot.update(p, aspect, reduced)
        const labels = shot.labels(p)
        if (p >= 0.38 && p < 0.55) {
          start ??= shot.camera.matrixWorld.clone()
          assert(shot.camera.matrixWorld.equals(start))
          assert.equal(labels.length, 4)
          assert.equal(labels[0].text, 'Separate excavations')
        }
        if (p === 0.56 || p === 0.79 || p === 0.61) assert.deepEqual(labels, [])
        for (const { text, world } of labels) {
          if (text === 'Separate excavations') continue
          const name = text.split(' · ')[0]
          const [x, y, z] = finds.get(name)
          assert.equal(world[0], x)
          assert(world[1] > y && world[1] - y < 1.1)
          assert.equal(world[2], z)
          const point = new Vector3(x, y, z).project(shot.camera)
          assert(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1)
          seen.add(name)
        }
      }
      assert.equal(seen.size, 5)
    }
  shot.update(0.46, 0.18, false)
  assert(!shot.labels(0.46).some(({ text }) => /coins|plaque/.test(text)))
  shot.dispose()
})

test('Min River splits toward the viewer and spills from inner to outer only at high water', () => {
  const shot = createShot('dujiangyan', true)
  assert.match(shot.note, /looking upstream/)
  const direction = (name) => shot.scene.getObjectByName(name).getWorldDirection(new Vector3())
  for (const aspect of [16 / 9, 9 / 19.5])
    for (const reduced of [true, false]) {
      for (const p of [0.66, 0.02, 0.85, 0.45, 0.56, 0.7]) {
        shot.update(p, aspect, reduced)
        assert(shot.camera.getWorldDirection(new Vector3()).z < 0)
        for (const name of ['Inner River', 'Outer River', 'Baopingkou']) assert(direction(name).z > 0)
        assert(direction('Feishayan').x < 0)
        assert.equal(
          shot.scene.getObjectByName('Feishayan').visible,
          shot.scene.getObjectByName('Inner River').position.y > 0.085,
        )
        if (p === 0.45) {
          const positions = shot
            .labels(p)
            .map((label) => new Vector3(...label.world).project(shot.camera))
          assert(positions[0].x > 0 && positions[1].x < 0)
        }
      }
    }
  shot.dispose()
})

test('the Wuhan press reference preserves the uncertain dating and witness disclaimer', () => {
  const shot = createShot('wuhan', true)
  assert.equal(shot.sources[0].title, 'Platen press, estimated 1930s')
  assert.match(shot.note, /Imagined print shop/)
  assert.match(shot.note, /particular witness/)
  shot.dispose()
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

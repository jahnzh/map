import type { PerspectiveCamera, Scene } from 'three'
import type { Label } from './stage.ts'
import { dujiangyan } from './dujiangyan.ts'
import { wuhan } from './wuhan.ts'
import { silt } from './silt.ts'
import { kaifeng } from './street.ts'

type Shot = {
  scene: Scene
  camera: PerspectiveCamera
  update: (p: number, aspect: number, reduced: boolean) => void
  dispose: () => void
  labels?: (p: number) => Label[]
  note: string
  sources?: Array<{ title: string; url: string; credit: string }>
}

// The chapter drawer also contains the story sources for each scene.
export function createShot(id: string, lowPower: boolean): Shot {
  switch (id) {
    case 'dujiangyan':
      return dujiangyan(lowPower)
    case 'wuhan':
      return {
        ...wuhan(lowPower),
        sources: [
          {
            title: 'Platen press, estimated 1930s',
            url: 'https://collections.museumsvictoria.com.au/items/715289',
            credit:
              'Museums Victoria, HT 15172. Date and drive mechanism uncertain. Mechanical reference only. No specific Wuhan machine identified.',
          },
        ],
      }
    case 'silt':
      return {
        ...silt(lowPower),
        sources: [
          {
            title: 'Sediment and channel elevation',
            url: 'https://www.nature.com/articles/s41598-018-30497-4',
            credit: 'Scientific Reports (2018), discussion of sedimentation in the lower Yellow River.',
          },
        ],
      }
    case 'street':
    case 'return':
    case 'siege':
      return kaifeng(id, lowPower)
    default:
      throw new Error('Unknown model shot ' + id)
  }
}

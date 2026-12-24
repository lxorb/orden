import { capture } from '../capture'
import { SOUND } from './container'
import { type Take, take } from './take'
import { pcmOf, RATE } from './wav'

export function takeSound(heard: (sound: Float32Array) => void, over: () => void): Promise<Take> {
  return take(null, '', over, async (piece) => {
    let sound: Float32Array = new Float32Array()
    let handed = 0
    const hand = (least: number) => {
      if (sound.length - handed < least) return
      piece(new Blob([pcmOf(sound.subarray(handed))]), SOUND)
      handed = sound.length
    }
    const close = await capture((all) => {
      sound = all
      hand(RATE)
      heard(all)
    }, over)
    return {
      type: SOUND,
      stop: () => {
        close()
        hand(1)
        return Promise.resolve()
      },
    }
  })
}

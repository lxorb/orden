import { quietly } from '../../platform/src/api'
import { isDemoPlay } from '../../showcase/src/api'
import { frame, pause } from './kit'
import { sceneOf } from './loops'
import type { Stage } from './run'

export async function loop(stage: Stage, site: string): Promise<void> {
  const asked = new URLSearchParams(location.search)
  const hold = asked.has('hold')
  const scene = sceneOf(asked.get('demo'), stage)
  await scene.ready()
  let playing = !hold
  let spent = 0
  let last = 0
  let ticking = false
  let broken = false
  const draw = () => {
    if (broken) return
    try {
      scene.tick(spent % scene.period, spent)
    } catch (error: unknown) {
      quietly(error)
      broken = true
    }
  }
  const tick = (now: number) => {
    if (playing) spent += Math.min(100, now - last)
    last = now
    draw()
    ticking = !broken && (playing || hold)
    if (ticking) requestAnimationFrame(tick)
  }
  const wake = () => {
    if (ticking) return
    last = performance.now()
    ticking = true
    requestAnimationFrame(tick)
  }
  addEventListener('message', (event: MessageEvent<unknown>) => {
    if (hold || event.origin !== site || event.source !== parent || !isDemoPlay(event.data)) return
    playing = event.data.play
    if (playing) wake()
  })
  draw()
  await frame()
  await frame()
  wake()
  if (hold) await pause(900)
  parent.postMessage({ orden: 'demo', ready: true }, site)
}

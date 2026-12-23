import { isDemoPlay } from '../../showcase/src/api'
import { frame, pause } from './kit'
import { loopScenes } from './loops'
import type { Stage } from './run'

export async function loop(stage: Stage, site: string): Promise<void> {
  const asked = new URLSearchParams(location.search)
  const hold = asked.has('hold')
  const scenes = loopScenes(stage)
  const scene = scenes[asked.get('demo') ?? ''] ?? scenes.canvas
  await scene.ready?.()
  let playing = !hold
  let still = false
  let spent = 0
  let last = performance.now()
  let ticking = false
  const phase = () => (still ? scene.still : (spent / scene.period) % 1)
  let broken = false
  const drawn = () => {
    if (broken) return false
    try {
      scene.tick(phase(), spent)
      return true
    } catch {
      broken = true
      return false
    }
  }
  const tick = (now: number) => {
    if (playing && !still) spent += Math.min(100, now - last)
    last = now
    ticking = drawn() && (playing || hold) && !still
    if (ticking) requestAnimationFrame(tick)
  }
  const wake = () => {
    last = performance.now()
    if (!ticking) {
      ticking = true
      requestAnimationFrame(tick)
    }
  }
  addEventListener('message', (event: MessageEvent<unknown>) => {
    if (hold || event.origin !== site || event.source !== parent || !isDemoPlay(event.data)) return
    still ||= event.data.still === true
    playing = event.data.play === true
    if (still) drawn()
    else if (playing) wake()
  })
  drawn()
  await frame()
  await frame()
  wake()
  if (hold) await pause(900)
  parent.postMessage({ orden: 'demo', ready: true }, site)
}

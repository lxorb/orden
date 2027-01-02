import { freeScroll } from '../../camera/src/api'
import { invoke, isDesktop, platform } from '../../platform/src/api'

const tell = (on: boolean) => void invoke('touchpad_pan', { on }).catch(() => undefined)
function hear(): () => void {
  const heard = import('../../windows/src/api')
    .then(({ hearHere }) =>
      Promise.allSettled([
        hearHere('orden://touchpad-pan', ({ dx, dy }) => freeScroll.pan(dx, dy, performance.now())),
        hearHere('orden://touchpad', ({ fingers }) => freeScroll.fingers(fingers)),
      ]),
    )
    .catch(() => [])
  tell(true)
  return () => {
    void heard.then((all) => {
      for (const one of all) if (one.status === 'fulfilled') one.value()
    })
    tell(false)
  }
}
let holders = 0
let unhear: (() => void) | null = null
export function holdFreeScroll(): () => void {
  if (!isDesktop || platform() !== 'windows') return () => undefined
  holders += 1
  unhear ??= hear()
  return () => {
    holders -= 1
    if (holders > 0) return
    unhear?.()
    unhear = null
  }
}

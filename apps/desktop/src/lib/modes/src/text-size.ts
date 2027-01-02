import { modes } from './modes.svelte'
import { cameraWheel, NOTCH, wheelPixels } from '../../camera/src/api'
import { isDesktop } from '../../platform/src/api'

const ONE_NOTCH = 50
const overNote = (target: EventTarget | null): boolean => target instanceof Element && !!target.closest('.orden-write')
export function watchTextSize(): () => void {
  let turned = 0
  return cameraWheel(window, {
    scrolls: 'engine',
    takes: ({ target }) => isDesktop || overNote(target),
    zoom: (event, by) => {
      if (!overNote(event.target)) return
      const grows = Math.log(by) / Math.log(NOTCH)
      turned = turned * grows < 0 ? grows : turned + grows
      const step = Math.sign(Math.abs(wheelPixels(event).y) >= ONE_NOTCH ? grows : Math.trunc(turned))
      if (!step) return
      turned = 0
      modes.step('zoom', step)
    },
  })
}

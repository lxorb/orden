import { modes } from './modes.svelte'
import { isDesktop } from '../../platform/src/api'

export function sizeStepFor(
  event: { ctrlKey: boolean; deltaY: number; defaultPrevented: boolean },
  overNote: boolean,
): number {
  if (!event.ctrlKey || event.defaultPrevented || !event.deltaY || !overNote) return 0
  return event.deltaY < 0 ? 1 : -1
}
function overNote(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('.orden-write')
}
export function watchTextSize(): () => void {
  const onWheel = (event: WheelEvent) => {
    const step = sizeStepFor(event, overNote(event.target))
    if (!step) {
      if (isDesktop && event.ctrlKey) event.preventDefault()
      return
    }
    event.preventDefault()
    modes.step('zoom', step)
  }
  window.addEventListener('wheel', onWheel, { passive: false })
  return () => window.removeEventListener('wheel', onWheel)
}

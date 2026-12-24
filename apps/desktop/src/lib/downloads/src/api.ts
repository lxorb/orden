import { pressLoaded } from '@orden/contracts'
import { handOutDownloads, handsOut, isDesktop } from '../../platform/src/api'

export interface Press {
  target: Element | null
  x: number | null
  y: number | null
  at: number
}
let last: Press | null = null
export const lastPress = (): Press | null => last
function heard(event: PointerEvent | MouseEvent) {
  const target = event.target instanceof Element ? event.target : null
  const keyed = event.type === 'click' && event.detail === 0
  last = {
    target,
    x: keyed ? null : event.clientX,
    y: keyed ? null : event.clientY,
    at: event.timeStamp,
  }
}
let watching = false
export function watchPresses(): void {
  if (watching || typeof window === 'undefined') return
  watching = true
  handOutDownloads()
  window.addEventListener('pointerdown', heard, { capture: true, passive: true })
  window.addEventListener('click', heard, { capture: true, passive: true })
}
export interface Origin {
  element?: Element | null
  tab?: string
}
export function downloadStarted(name: string, from: Origin = {}): void {
  if (typeof document === 'undefined') return
  const press = last
  void import('./flight').then(
    (one) => one.started(name, from, press),
    () => undefined,
  )
}
export const savesHere = (): boolean => isDesktop && !handsOut()
export const giveOut = (
  name: string,
  handed: Blob | (() => Promise<Blob>),
  from: Origin = {},
  key: string = name,
): Promise<string | null> => pressLoaded(() => import('./give-out')).then((one) => one.giveOut(name, handed, from, key))
export const chooseSaveTarget = (
  file: string,
  filters?: { name: string; extensions: string[] }[],
): Promise<string | null> => pressLoaded(() => import('./give-out')).then((one) => one.chooseSaveTarget(file, filters))
export const savedTo = (target: string): Promise<void> =>
  pressLoaded(() => import('./give-out')).then((one) => one.savedTo(target))

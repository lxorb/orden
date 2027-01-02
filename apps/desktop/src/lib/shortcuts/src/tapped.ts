import { DoubleTap, type Modifier } from '../../double-tap/src/api'
import { fromPage } from '../../ui-kit/src/api'
import { type AppContext, runEntry } from './registry'
import { shortcuts } from './shortcuts.svelte'

type Hearer = (key: Modifier) => void
const hearers: Hearer[] = []
export function hearTaps(hearer: Hearer): () => void {
  hearers.push(hearer)
  return () => {
    const at = hearers.lastIndexOf(hearer)
    if (at >= 0) hearers.splice(at, 1)
  }
}
export function heard(key: Modifier): void {
  hearers.at(-1)?.(key)
}
function listenForTaps(target: Window): () => void {
  const taps = new DoubleTap()
  const end = new AbortController()
  const on = (type: string, run: (event: Event) => void) =>
    target.addEventListener(type, run, { capture: type !== 'keyup', passive: true, signal: end.signal })
  const key = (type: 'keydown' | 'keyup', run: (event: KeyboardEvent) => void) =>
    on(type, (event) => {
      if (!fromPage(event)) run(event as KeyboardEvent)
    })
  key('keydown', (event) => taps.pressed(event, event.timeStamp))
  key('keyup', (event) => {
    const tapped = taps.released(event, event.timeStamp)
    if (tapped) heard(tapped)
  })
  on('pointerdown', () => taps.broken())
  on('wheel', () => taps.broken())
  on('blur', (event) => {
    if (event.target === target) taps.broken()
  })
  return () => end.abort()
}
export function hearKeys(context: () => AppContext, target: Window = window): () => void {
  const unlisten = listenForTaps(target)
  const unhear = hearTaps((key) => {
    const entry = shortcuts.commandOn(key)
    if (entry) runEntry(entry.id, { ...context(), tapped: true }, 'shortcut')
  })
  return () => {
    unlisten()
    unhear()
  }
}

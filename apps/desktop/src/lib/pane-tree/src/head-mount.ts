import { untilLoaded } from '@orden/contracts'
import type { EditorView } from '@orden/editor'
import type { Tab } from '../../documents/src/api'

type Mount = (place: HTMLElement, tab: Tab, view?: EditorView) => () => void
let loaded: Mount | null = null
export const headOf: Mount = (place, tab, view) => {
  if (loaded) return loaded(place, tab, view)
  let release: (() => void) | null = null
  let gone = false
  void untilLoaded(() => import('./note-head')).then(({ mountHead }) => {
    loaded = mountHead
    if (!gone) release = mountHead(place, tab, view)
  })
  return () => {
    gone = true
    release?.()
  }
}

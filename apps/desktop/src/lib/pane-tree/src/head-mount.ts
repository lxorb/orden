import type { EditorView } from '@orden/editor'
import type { Tab } from '../../documents/src/api'

type Mount = (place: HTMLElement, current: EditorView, one: Tab) => () => void
let loaded: Mount | null = null
export function headOf(one: Tab): (place: HTMLElement, current: EditorView) => () => void {
  return (place, current) => {
    if (loaded) return loaded(place, current, one)
    let release: (() => void) | null = null
    let gone = false
    void import('./note-head').then(({ mountHead }) => {
      loaded = mountHead
      if (!gone) release = mountHead(place, current, one)
    })
    return () => {
      gone = true
      release?.()
    }
  }
}

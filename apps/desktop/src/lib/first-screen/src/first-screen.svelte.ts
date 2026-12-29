import type { EditorView } from '@orden/editor'
import { forget, samePath, stored, mark, wordsHash } from '../../platform/src/api'
import { protection } from '../../protect/src/api'
import type { Draft, Session } from '../../session/src/api'

export const KEY = 'orden:first-screen'
const PATIENCE = 8000
export interface Level {
  tag: string
  className: string
  style: string
}
export type Look = Record<string, string>
export interface Kept {
  build: string
  path: string | null
  words: string
  area: { width: number; height: number }
  box: { left: number; top: number; width: number; height: number }
  levels: Level[]
  shift: number
  inset: number
  anchor: number
  at: number
  lines: string
  css: string
  look: Look
}
export const NAMED = String.fromCharCode(0x37c)
export const RENAMED = String.fromCharCode(0x37d)
export function sameNote(one: string | null, other: string | null): boolean {
  return one === null || other === null ? one === other : samePath(one, other)
}
export function frontOf(state: Session): Draft | null {
  const front = (() => {
    const frame = state.layout?.frame
    if (frame?.kind !== 'pane' || frame.pane.stacked === true) return null
    if (frame.pane.active < 0) return null
    return frame.pane.tabs[frame.pane.active] ?? frame.pane.tabs[0] ?? null
  })()
  return front?.kind === 'note' && front.reading !== true ? front : null
}
class FirstScreen {
  showing = $state.raw<Kept | null>(null)
  pressed: { x: number; y: number } | null = null
  typed = $state.raw<{ path: string | null; words: string } | null>(null)
  left = false
  private risen = false
  private patience: ReturnType<typeof setTimeout> | undefined
  rise(): boolean {
    const first = !this.risen
    this.risen = true
    return first
  }
  async arm(state: Session, words: (front: Draft) => Promise<string | null>): Promise<void> {
    const front = frontOf(state)
    if (!front) return
    if (protection.locked(front.path)) {
      this.forget()
      return
    }
    const kept = stored(KEY) as Kept | null
    if (kept?.build !== __ORDEN_BUILD__ || !sameNote(kept.path, front.path)) return
    const text = front.dirty ? front.doc : await words(front)
    if (text === null || wordsHash(text) !== kept.words) return
    this.showing = kept
    this.patience = setTimeout(() => this.drop(), PATIENCE)
  }
  lineUp(view: EditorView, kept: Kept): void {
    const scroller = view.scrollDOM.getBoundingClientRect().top
    const line = view.lineBlockAt(Math.min(kept.anchor, view.state.doc.length))
    view.scrollDOM.scrollTop += line.top + view.documentTop - scroller - kept.at
  }
  handTo(view: EditorView): void {
    const pressed = this.pressed
    if (pressed) {
      const at = view.posAtCoords(pressed)
      if (at !== null) view.dispatch({ selection: { anchor: at } })
      view.focus()
    }
    mark('first screen handed to the editor')
    this.clear()
  }
  type(words: string): void {
    const to = this.showing ?? this.typed
    if (to) this.typed = { path: to.path, words: (this.typed?.words ?? '') + words }
  }
  leave(): void {
    this.left = true
    this.drop()
  }
  forget(): void {
    forget(KEY)
  }
  drop(): void {
    if (this.showing) mark('first screen dropped')
    this.clear()
  }
  private clear(): void {
    clearTimeout(this.patience)
    this.showing = null
    this.pressed = null
  }
}
export const firstScreen = new FirstScreen()

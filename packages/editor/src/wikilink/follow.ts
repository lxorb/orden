import type { EditorState } from '@codemirror/state'
import { type Command, EditorView } from '@codemirror/view'
import { isTabFile, linkTarget, personOf, type Wikilink } from '@orden/markdown/links'
import { type LinkPress, linkOpener, MAC, modifier } from '../links'
import { linkAt } from './at'
import { jumpFor, jumpForHref, type NoteIndex, noteIndex, type NoteJump, type NoteOpener, noteOpener } from './notes'

const HOW = {
  open: { mac: '⌘-click to open the note', other: 'Ctrl+Click to open the note' },
  create: { mac: '⌘-click to create the note', other: 'Ctrl+Click to create the note' },
  file: { mac: '⌘-click to open the link', other: 'Ctrl+Click to open the link' },
} as const
export function noteLinkTitle(link: Wikilink, missing: boolean): string {
  const wording = isTabFile(link.target) ? HOW.file : HOW[missing ? 'create' : 'open']
  return `${linkTarget(link)}\n${MAC ? wording.mac : wording.other}`
}
export function jumpAt(state: EditorState, pos: number): NoteJump | null {
  const link = linkAt(state, pos)
  return link && jumpFor(state.facet(noteIndex), link, link.kind)
}
export const followNoteAtCaret: Command = ({ state }) => {
  const jump = jumpAt(state, state.selection.main.head)
  if (jump) state.facet(noteOpener)(jump)
  return jump !== null
}
const MAIN = 0
const MIDDLE = 1
const WEB_ADDRESS = /^[a-z][a-z\d+.-]*:|^\/\//i
type JumpOf = (href: string) => NoteJump | null
export interface Openers {
  index: NoteIndex
  openLink: (href: string, press: LinkPress) => void
  openNote: NoteOpener
}
export const asksToFollow = (press: LinkPress): boolean =>
  press.button === MIDDLE || (press.button === MAIN && modifier(press))
function opened({ index, openLink, openNote }: Openers, link: Element, press: LinkPress, noteOf: JumpOf): boolean {
  const href = ['data-href', 'data-refused', 'href'].map((one) => link.getAttribute(one)).find(Boolean) ?? ''
  const person = personOf(href)
  const web = !link.matches('.wikilink') && WEB_ADDRESS.test(href)
  const jump = web ? null : noteOf(href)
  if (person) {
    if (press.button === MAIN) index.people?.show(person, link)
  } else if (web) openLink(href, press)
  else if (jump) openNote(jump, press)
  else return false
  return true
}
const anchored =
  (index: NoteIndex, link: Element, makes = false): JumpOf =>
  (href) =>
    jumpForHref(index, href, link.matches('.wikilink'), makes)
export const followAnchor = (openers: Openers, link: Element, press: LinkPress): boolean =>
  opened(openers, link, press, anchored(openers.index, link, true))
export function followLink({ state }: EditorView, link: Element, event: MouseEvent, noteOf?: JumpOf): boolean {
  const plain = link.matches('.is-link') || !link.closest('.cm-content') || state.readOnly
  if (!asksToFollow(event) && !(plain && event.button === MAIN)) return false
  const index = state.facet(noteIndex)
  const openers = { index, openLink: state.facet(linkOpener), openNote: state.facet(noteOpener) }
  if (!opened(openers, link, event, noteOf ?? anchored(index, link))) return false
  event.preventDefault()
  return true
}
const linkIn = (event: Event, which: string): Element | null =>
  event.target instanceof Element ? event.target.closest(which) : null
export const linkClicks = EditorView.domEventHandlers({
  mousedown(event, view) {
    const link = linkIn(event, '.mention, .orden-link:is([data-href], [data-refused], [data-note])')
    if (!link) return false
    return followLink(view, link, event, () => {
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
      return pos === null ? null : jumpAt(view.state, pos)
    })
  },
})
export function followAnchors(element: HTMLElement, editor: () => EditorView) {
  element.addEventListener('mousedown', (event) => {
    const link = event.defaultPrevented ? null : linkIn(event, 'a[href]')
    if (link && followLink(editor(), link, event)) event.stopPropagation()
  })
  keepAnchors(element)
}
export function keepAnchors(element: HTMLElement, which = 'a[href]') {
  for (const type of ['click', 'auxclick']) {
    element.addEventListener(type, (event) => {
      if (linkIn(event, which)) event.preventDefault()
    })
  }
}

import type { EditorState } from '@codemirror/state'
import { type Command, EditorView } from '@codemirror/view'
import { isTabFile, linkTarget, personOf, type Wikilink } from '@orden/markdown/links'
import { linkOpener, MAC, modifier } from '../links'
import { linkAt } from './at'
import { jumpFor, jumpForHref, noteIndex, type NoteJump, noteOpener } from './notes'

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
export function followLink(
  { state }: EditorView,
  link: Element,
  event: MouseEvent,
  noteOf: (href: string) => NoteJump | null,
): boolean {
  const main = event.button === MAIN
  const plain = link.matches('.is-link') || !link.closest('.cm-content')
  if (event.button !== MIDDLE && !(main && (plain || modifier(event) || state.readOnly))) return false
  const href = ['data-href', 'data-refused', 'href'].map((one) => link.getAttribute(one)).find(Boolean) ?? ''
  const person = personOf(href)
  const web = !link.matches('.wikilink') && WEB_ADDRESS.test(href)
  const jump = web ? null : noteOf(href)
  if (person) {
    if (main) state.facet(noteIndex).people?.show(person, link)
  } else if (web) state.facet(linkOpener)(href, event)
  else if (jump) state.facet(noteOpener)(jump, event)
  else return false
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
    if (!link) return
    const view = editor()
    const wiki = link.matches('.wikilink')
    const index = view.state.facet(noteIndex)
    if (followLink(view, link, event, (href) => jumpForHref(index, href, wiki))) event.stopPropagation()
  })
  for (const type of ['click', 'auxclick']) {
    element.addEventListener(type, (event) => {
      if (linkIn(event, 'a[href]')) event.preventDefault()
    })
  }
}

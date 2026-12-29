import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { loadFor } from '@orden/markdown/engines'
import { sectionOf } from '@orden/markdown/sections'
import { mapSources } from '@orden/markdown/sources'
import { element } from '../element'
import { imageResolver } from '../images'
import { followAnchors } from '../links'
import { attributeValue } from '../live-preview/image/markup'
import type { LinkSpan } from './at'
import { noteIndex } from './notes'

export function previewCard(view: EditorView, name: string, words: string, className = 'orden-note-preview') {
  const body = element('div', 'orden-note-preview-body orden-write', {}, words)
  followAnchors(body, () => view, true)
  return { dom: element('div', className, {}, element('div', 'orden-note-preview-name', {}, name), body), body }
}
const REMOTE = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i
export async function renderNote(source: string, path: string | null, state: EditorState): Promise<string> {
  const host = state.facet(noteIndex).render
  if (host) return host(source, path)
  const [{ renderMarkdown }] = await Promise.all([import('@orden/markdown'), loadFor(source)])
  const html = renderMarkdown(source, { footnotes: true, escapeHtml: true })
  const resolve = state.facet(imageResolver)
  return mapSources(html, (src) => (REMOTE.test(src) ? null : attributeValue(resolve(src.replace(/&amp;/g, '&')))))
}
const NOT_FOUND = 'Note not found'
interface Card {
  most: number
  current: () => boolean
  shown: (html: string) => void
  missing: (words: string) => void
  mounts?: (source: string, section: string) => Promise<boolean>
}
export function fillFrom(state: EditorState, path: string | null, link: LinkSpan, card: Card): path is string {
  const index = state.facet(noteIndex)
  if (path === null || index.locked?.(path)) {
    card.missing(path === null ? NOT_FOUND : 'Protected')
    return false
  }
  const fill = async (source: string | null) => {
    if (!card.current()) return
    const section = source === null ? null : sectionOf(source, link)
    if (source === null || section === null) {
      card.missing(NOT_FOUND)
      return
    }
    if (await card.mounts?.(source, section)) return
    const html = await renderNote(section.slice(0, card.most), path, state)
    if (card.current()) card.shown(html)
  }
  void index
    .read(path)
    .then(fill)
    .catch(() => card.current() && card.missing(NOT_FOUND))
  return true
}

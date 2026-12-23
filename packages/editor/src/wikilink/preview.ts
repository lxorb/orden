import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { loadFor } from '@orden/markdown/engines'
import { mapSources } from '@orden/markdown/sources'
import { element } from '../element'
import { imageResolver } from '../images'
import { followAnchors } from '../links'
import { attributeValue } from '../live-preview/image/markup'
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

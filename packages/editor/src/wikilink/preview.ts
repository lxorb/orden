import type { EditorState } from '@codemirror/state'
import { loadFor } from '@orden/markdown/engines'
import { mapSources } from '@orden/markdown/sources'
import { imageResolver } from '../images'
import { attributeValue } from '../live-preview/image/markup'
import { noteIndex } from './notes'

const REMOTE = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i
export async function renderNote(source: string, path: string | null, state: EditorState): Promise<string> {
  const host = state.facet(noteIndex).render
  if (host) return host(source, path)
  const [{ renderMarkdown }] = await Promise.all([import('@orden/markdown'), loadFor(source)])
  const html = renderMarkdown(source, { footnotes: true, escapeHtml: true })
  const resolve = state.facet(imageResolver)
  return mapSources(html, (src) => (REMOTE.test(src) ? null : attributeValue(resolve(src.replace(/&amp;/g, '&')))))
}

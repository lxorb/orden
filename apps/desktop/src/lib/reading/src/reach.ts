import type { Into } from '@orden/contracts'
import { ANSWERED_LANGUAGES } from '@orden/markdown/diagrams'
import { findLinks, type LinkKind, rowsOf } from '@orden/markdown/links'

export interface Reaching {
  readonly version: number
  reachedOf(from: Into, link: { kind: LinkKind; target: string }): string | null
}
export function reachKey(doc: string, path: Into, index: Reaching): string {
  if (doc.includes('![[')) return `${index.version}`
  const rows = rowsOf(doc)
  if (rows.some(({ code }) => code && ANSWERED_LANGUAGES.has(code.language))) return `${index.version}`
  return findLinks(rows)
    .map((link) => index.reachedOf(path, link) ?? '')
    .join('\n')
}

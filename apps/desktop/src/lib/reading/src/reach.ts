import type { Into } from '@orden/contracts'
import { findLinks, type LinkKind } from '@orden/markdown/links'

export interface Reaching {
  readonly version: number
  reachedOf(from: Into, link: { kind: LinkKind; target: string }): string | null
}
const ASKS = /```(?:query|tasks)|!\[\[/
export function reachKey(doc: string, path: Into, index: Reaching): string {
  if (ASKS.test(doc)) return `${index.version}`
  return findLinks(doc)
    .map((link) => index.reachedOf(path, link) ?? '')
    .join('\n')
}

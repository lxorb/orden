import {
  isBaseTarget,
  isCanvasTarget,
  isChatTarget,
  isHtmlTarget,
  isTermTarget,
  isPagesTarget,
  isPdfTarget,
  isWebTarget,
} from '@orden/markdown/links'
import { isMarkdownPath } from '../../platform/src/api'
import type { TabKind } from '../../tab-kinds/src/api'

export type Opener = 'pdf' | 'web' | 'html' | 'pages' | 'canvas' | 'view' | 'chat' | 'term' | 'note'
export function openerFor(path: string, isUrlNote: (path: string) => boolean): Opener | null {
  if (isPdfTarget(path)) return 'pdf'
  if (isWebTarget(path)) return 'web'
  if (isHtmlTarget(path)) return 'html'
  if (isMarkdownPath(path) && isUrlNote(path)) return 'web'
  if (isPagesTarget(path)) return 'pages'
  if (isCanvasTarget(path)) return 'canvas'
  if (isBaseTarget(path)) return 'view'
  if (isChatTarget(path)) return 'chat'
  if (isTermTarget(path)) return 'term'
  return 'note'
}
export function kindOpened(opener: Opener): TabKind {
  if (opener === 'html') return 'web'
  return opener === 'term' ? 'terminal' : opener
}
export function opensAsWords(path: string): boolean {
  const opener = openerFor(path, () => false)
  return opener === 'note' || opener === 'html'
}
export function fileAddress(path: string): string {
  const slashed = path.replace(/\\/g, '/').replace(/%/g, '%25')
  const url = new URL('file:///')
  const share = /^\/\/([^/]+)(\/.*)?$/.exec(slashed)
  if (share) {
    url.host = share[1] ?? ''
    url.pathname = share[2] ?? '/'
  } else url.pathname = slashed.startsWith('/') ? slashed : `/${slashed}`
  return url.href
}
export function sharedKind(path: string): 'canvas' | 'pages' | 'channel' | 'note' {
  if (isCanvasTarget(path)) return 'canvas'
  if (isPagesTarget(path)) return 'pages'
  return isChatTarget(path) ? 'channel' : 'note'
}

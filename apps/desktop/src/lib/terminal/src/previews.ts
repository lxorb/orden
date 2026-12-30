import type { PreviewedTab, ScreenPreview } from '@orden/contracts'
import { quietly } from '../../platform/src/api'
import { peekHistory } from './history'
import { readSpec } from './spec'

// eslint-disable-next-line no-control-regex -- the terminal's own control characters are what is taken out
const CONTROLS = /\x1b\[[^@-~]*[@-~]?|\x1b\](?:[^\x07\x1b]|\x1b(?!\\))*(?:\x07|\x1b\\)?|\x1b[^]?|[\0-\x08\v-\x1f]/g
export const plainOf = (printed: string): string => printed.replace(CONTROLS, '')
export function screenText(serialized: string, rows: number): string {
  const lines = plainOf(serialized).split('\n')
  while (lines.length && !lines[lines.length - 1]?.trim()) lines.pop()
  return lines.slice(-Math.max(rows, 1)).join('\n')
}
export async function scrollbackOf(tab: PreviewedTab): Promise<ScreenPreview | null> {
  const live = await import('./sessions.svelte').then((one) => one.screenOf(tab)).catch(quietly)
  if (live) return live
  const key = readSpec(tab.doc)?.key ?? ''
  const history = await peekHistory({ space: tab.home, key })
  return history ? { text: screenText(history.text, history.rows), cols: history.cols } : null
}

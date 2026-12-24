import { wholeValues } from './values'

export interface TextEdit {
  from: number
  to: number
  insert: string
}
export const endingOf = (text: string): '\r\n' | '\n' => (text.includes('\r\n') ? '\r\n' : '\n')
function leadsPair(text: string, at: number): boolean {
  const code = text.charCodeAt(at)
  return code >= 0xd800 && code <= 0xdbff
}
export function sharedStart(one: string, other: string): number {
  const most = Math.min(one.length, other.length)
  let at = 0
  while (at < most && one.charCodeAt(at) === other.charCodeAt(at)) at++
  return at
}
export function sharedEnd(one: string, other: string, start: number): number {
  const most = Math.min(one.length, other.length) - start
  let at = 0
  while (at < most && one.charCodeAt(one.length - 1 - at) === other.charCodeAt(other.length - 1 - at)) at++
  return at
}
export function oneEdit(held: string, mine: string): TextEdit | null {
  if (held === mine) return null
  let front = sharedStart(held, mine)
  if (front > 0 && leadsPair(held, front - 1)) front--
  let back = sharedEnd(held, mine, front)
  if (back > 0 && leadsPair(held, held.length - back - 1)) back--
  const edit = { from: front, to: held.length - back, insert: mine.slice(front, mine.length - back) }
  return wholeValues(held, [edit])[0] ?? null
}
export function appliedEdits(before: string, edits: readonly TextEdit[]): string {
  let text = ''
  let at = 0
  for (const edit of edits) {
    text += before.slice(at, edit.from) + edit.insert
    at = edit.to
  }
  return text + before.slice(at)
}

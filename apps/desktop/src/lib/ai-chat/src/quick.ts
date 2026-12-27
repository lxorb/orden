import { sharedEnd, sharedStart } from '@orden/markdown/edits'

export type ContextKind = 'selection' | 'note' | 'page' | 'thread'
export function insertion(doc: string, at: number, answer: string): { from: number; words: string; trail: string } {
  const end = doc.indexOf('\n', Math.min(Math.max(at, 0), doc.length))
  const from = end === -1 ? doc.length : end
  const before = doc.slice(0, from)
  const after = doc.slice(from)
  const lead = before.trim() ? '\n'.repeat(2 - breaks(/\n*$/, before)) : ''
  const trail = after.trim() ? '\n'.repeat(2 - breaks(/^\n*/, after)) : ''
  return { from, words: lead + answer.trim(), trail }
}
function breaks(at: RegExp, text: string): number {
  return Math.min(2, at.exec(text)?.[0].length ?? 0)
}
export function carried(before: string, after: string, at: number): number {
  const head = sharedStart(before, after)
  if (at <= head) return at
  const tail = sharedEnd(before, after, head)
  return at >= before.length - tail ? at + after.length - before.length : after.length - tail
}

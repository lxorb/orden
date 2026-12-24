import type { Member, Who } from '@orden/chats'
import { MOST_BODY } from '@orden/chats/limits'
import { folded } from '@orden/chats/search'
import { rowsOf } from '@orden/markdown/links'

export type EnterDoes = 'send' | 'line' | 'editor'
export function enterDoes(before: string, held: { shift: boolean; mod: boolean; soft: boolean }): EnterDoes {
  if (held.mod) return 'send'
  if (held.shift) return 'line'
  if (held.soft || openFence(before) || inList(before)) return 'editor'
  return 'send'
}
function openFence(before: string): boolean {
  const last = rowsOf(before).at(-1)?.code
  return last?.fenced === true && !last.closed
}
function inList(before: string): boolean {
  const line = before.slice(before.lastIndexOf('\n') + 1)
  return /^\s*(?:[-*+]|\d{1,9}[.)])\s(?:\[[ xX]\]\s)?/.test(line)
}
export function mentionAt(text: string, caret: number): { from: number; query: string } | null {
  const line = text.slice(text.lastIndexOf('\n', caret - 1) + 1, caret)
  const at = line.lastIndexOf('@')
  if (at === -1) return null
  const query = line.slice(at + 1)
  if (/\s/.test(query) || query.length > 32) return null
  if (at > 0 && /[\p{L}\p{N}_]/u.test(line.charAt(at - 1))) return null
  return { from: caret - query.length - 1, query }
}
export type Special = 'orden' | 'here' | 'everyone'
export function ordenAsked(words: string): string | null {
  const found = /^\s*@orden(?:\s+([\s\S]*))?$/i.exec(words)
  return found ? (found[1] ?? '').trim() : null
}
export function mentionChoices(
  query: string,
  members: readonly Member[],
  me: Who | null,
  first = false,
): (Member | Special)[] {
  const wanted = folded(query)
  const named = members.filter((one) => one.who !== me)
  const names = (one: Member) => [one.nick ?? '', one.name].map(folded)
  const starts = named.filter((one) => names(one).some((name) => name.startsWith(wanted)))
  const inside = named.filter(
    (one) =>
      !starts.includes(one) && names(one).some((name) => name.split(/\s+/).some((word) => word.startsWith(wanted))),
  )
  const specials = (['orden', 'here', 'everyone'] as const).filter(
    (one) => one.startsWith(wanted) && (first || one !== 'orden'),
  )
  return [...starts, ...inside, ...specials].slice(0, 8)
}
export function mentionText(choice: Member | Special): string {
  return typeof choice === 'string' ? `@${choice} ` : `@${choice.nick ?? choice.name} `
}
export function trimmed(text: string): string {
  return text.replace(/^\s*\n/, '').replace(/\s+$/, '')
}
export function asFile(words: string, name: string): File | null {
  return words.length > MOST_BODY ? new File([words], `${name}.md`, { type: 'text/markdown' }) : null
}

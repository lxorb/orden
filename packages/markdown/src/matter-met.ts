import { type Matter, matterOf, opens } from './matter'
import { writtenFlowItems, writtenListItem } from './yaml'

interface List {
  lead: string
  items: string[]
  flow: boolean
}
function listOf(text: string): List | null {
  const lead = text.slice(0, text.search(/:(?=\s)/) + 1)
  const said = text.slice(lead.length)
  const items = said.trim() ? writtenFlowItems(said) : []
  if (items) return { lead, items, flow: !!said.trim() }
  const rows = said.trimEnd().split('\n')
  const under = rows.slice(1).map(writtenListItem)
  const read = under.filter((one) => one !== null)
  return rows[0]?.trim() || read.length < under.length ? null : { lead, items: read, flow: false }
}
export function metUnit(base: string | undefined, older: string, newer: string): string {
  if (newer === base || older === newer) return older
  if (older === base) return newer
  const [was, one, other] = [base === undefined ? null : listOf(base), listOf(older), listOf(newer)]
  if (!one || !other || (!one.items.length && !one.flow) || (!other.items.length && !other.flow)) return newer
  const items = [
    ...one.items.filter((item) => other.items.includes(item) || !was?.items.includes(item)),
    ...other.items.filter((item) => !one.items.includes(item) && !was?.items.includes(item)),
  ]
  const end = /\r?\n?$/.exec(newer)?.[0] ?? ''
  if (!items.length || (one.flow && other.flow)) return `${other.lead} [${items.join(', ')}]${end}`
  const row = /\n([ \t]*-[ \t]+)/.exec(other.flow ? older : newer)?.[1] ?? '  - '
  return `${other.lead}${end || '\n'}${items.map((item) => `${row}${item}`).join(end || '\n')}${end}`
}
function keyed(matter: Matter | null): Map<string, string> | null {
  const units = matter?.units.filter((unit) => unit.text.trim()) ?? []
  const held = new Map(units.map(({ key, text }) => [key ?? text, text]))
  return held.size === units.length ? held : null
}
function inOrder(first: Iterable<string>, other: Iterable<string>): string[] {
  const out = [...first]
  let next = out.length
  for (const key of [...other].reverse()) {
    const at = out.indexOf(key)
    if (at < 0) out.splice(next, 0, key)
    else next = at
  }
  return out
}
export interface Met {
  text: string
  ends: { base: number; older: number; newer: number }
  taken: boolean
}
export function metMatter(base: string, older: string, newer: string): Met | null {
  const was = matterOf(base)
  const [one, other] = [matterOf(older, !!was), matterOf(newer, !!was)]
  const said = (matter: Matter | null) => matter?.units.map((unit) => unit.text).join('')
  if (said(one) === said(was) || said(other) === said(was) || said(one) === said(other)) return null
  const unread = (text: string) => opens(text) || was?.units.some((unit) => unit.key && text.includes(unit.text))
  if ((!one && unread(older)) || (!other && unread(newer))) return null
  const [before, left, right] = [keyed(was), keyed(one), keyed(other)]
  const indents = new Set([one, other].flatMap((matter) => (matter ? [matter.indent] : [])))
  if (!before || !left || !right || indents.size > 1) return null
  const out: string[] = []
  let taken = false
  for (const key of inOrder(right.keys(), left.keys())) {
    const [held, mine, theirs] = [before.get(key), left.get(key), right.get(key)]
    if (mine !== undefined && theirs !== undefined) {
      const met = metUnit(held, mine, theirs)
      taken ||= met !== mine && mine !== held
      out.push(met)
    } else if (mine !== undefined ? mine !== held : theirs !== held) out.push(mine ?? theirs ?? '')
  }
  const fence = other ?? one ?? was
  const text = out.length && fence ? `${fence.open}${out.join('')}${fence.close}` : ''
  return { text, ends: { base: was?.to ?? 0, older: one?.to ?? 0, newer: other?.to ?? 0 }, taken }
}

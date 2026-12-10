import { diverge } from '../../src/diverge'
import { edits } from '../../src/diff'
import { analyse, type Edit } from '../../src/merge3'
import { nameKey } from '../../src/tree'
import type { AccountView, Classification, EntryView, View } from './adapters'

const MARKER = /mk\d+z/g
export function markersIn(text: string): string[] {
  return text.match(MARKER) ?? []
}
export interface Ledger {
  typed: Set<string>
  retired: Set<string>
  lost: Set<string>
  made: Set<string>
  copies: Set<string>
  restored: Map<string, number>
  deleted: Map<string, number>
  joined: Map<string, string>
  renamed: Map<string, { names: Set<string>; by: Set<number>; at: number }>
  touchedBy: Map<string, Set<number>>
}
export function ledger(initial: Iterable<string>): Ledger {
  return {
    typed: new Set(),
    retired: new Set(),
    lost: new Set(),
    made: new Set(initial),
    copies: new Set(),
    restored: new Map(),
    deleted: new Map(),
    joined: new Map(),
    renamed: new Map(),
    touchedBy: new Map(),
  }
}
function rewrote(base: string, sides: readonly (readonly Edit[])[], at: number): boolean {
  const all = sides.flat()
  let span = { from: at, to: at }
  for (let grew = true; grew;) {
    grew = false
    for (const edit of all) {
      if (edit.from >= span.from && edit.to <= span.to) continue
      const gap =
        edit.from >= span.to ? base.slice(span.to, edit.from) : base.slice(edit.to, Math.max(edit.to, span.from))
      if (gap.split(/\s+/).filter(Boolean).length > 1) continue
      span = { from: Math.min(span.from, edit.from), to: Math.max(span.to, edit.to) }
      grew = true
    }
  }
  return all.some(
    (edit) => edit.from >= span.from && edit.to <= span.to && /[\p{L}\p{N}]/u.test(base.slice(edit.from, edit.to)),
  )
}
export function insertedByBoth(classifications: readonly Classification[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const one of classifications) {
    if (one.held) continue
    const { alone } = analyse(one.base, one.local, one.remote)
    const sides = [edits(one.base, one.local, 'semantic'), edits(one.base, one.remote, 'semantic')]
    for (const mine of alone.local) {
      if (mine.from !== mine.to) continue
      for (const theirs of alone.remote) {
        if (theirs.from !== mine.from || theirs.to !== mine.to) continue
        if (rewrote(one.base, sides, mine.from)) continue
        const there = new Set(markersIn(theirs.insert))
        const twice = out.get(one.id) ?? new Set<string>()
        for (const marker of markersIn(mine.insert)) if (there.has(marker)) twice.add(marker)
        out.set(one.id, twice)
      }
    }
  }
  return out
}
function stem(name: string): string {
  const bare = name.replace(/ \d+$/, '').replace(/ \d+(\.[^.]*)$/, '$1')
  return bare === name ? nameKey(name) : stem(bare)
}
function sortedEntries(entries: readonly EntryView[]): string {
  return JSON.stringify(
    [...entries]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((entry) => [entry.id, entry.kind, entry.parent, entry.name, entry.pos ?? null]),
  )
}
function sortedTexts(texts: Record<string, string>): string {
  return JSON.stringify(Object.entries(texts).sort(([a], [b]) => (a < b ? -1 : 1)))
}
export function sameView(one: View, other: View): boolean {
  return (
    sortedEntries(one.entries) === sortedEntries(other.entries) && sortedTexts(one.texts) === sortedTexts(other.texts)
  )
}
export function judge(
  book: Ledger,
  account: AccountView,
  devices: readonly (View & { id: string })[],
  classifications: readonly Classification[],
  hiddenFrom: (device: string, id: string) => boolean = () => false,
): string[] {
  const failures: string[] = []
  for (const device of devices) {
    const seen = account.entries.filter((entry) => !hiddenFrom(device.id, entry.id))
    if (sortedEntries(device.entries) !== sortedEntries(seen)) {
      failures.push(`${device.id} holds another tree than the account`)
    }
    for (const [id, text] of Object.entries(account.texts)) {
      if (hiddenFrom(device.id, id) || device.away?.includes(id)) continue
      if ((device.texts[id] ?? '') !== text) failures.push(`${device.id} reads ${id} differently`)
    }
  }
  const live = new Map(account.entries.map((entry) => [entry.id, entry]))
  const names = new Set<string>()
  for (const entry of account.entries) {
    const key = `${entry.parent ?? ''}/${nameKey(entry.name)}`
    if (names.has(key)) failures.push(`two entries answer to ${key}`)
    names.add(key)
    if (entry.parent !== null && live.get(entry.parent)?.kind !== 'folder') {
      failures.push(`${entry.id} is in ${entry.parent}, which is not a live folder`)
    }
    if (!book.made.has(entry.id)) failures.push(`${entry.id} (${entry.name}) was made by nobody`)
  }
  for (const entry of account.entries) {
    const above = new Set<string>([entry.id])
    for (let at = entry.parent; at !== null; at = live.get(at)?.parent ?? null) {
      if (above.has(at)) {
        failures.push(`${entry.id} is inside itself`)
        break
      }
      above.add(at)
    }
  }
  const holder = new Map<string, string>()
  for (const [id, text] of Object.entries(account.texts)) {
    if (!live.has(id) || book.copies.has(id)) continue
    for (const marker of new Set(markersIn(text))) {
      const other = holder.get(marker)
      if (other !== undefined && other !== id) {
        failures.push(`${marker} is in ${other} and in ${id}`)
      }
      holder.set(marker, id)
    }
  }
  for (const id of account.gone ?? []) {
    if (!book.deleted.has(id)) failures.push(`${id} is deleted and nobody deleted it`)
  }
  const real = (id: string) => (live.has(id) ? id : (account.aliases?.[id] ?? book.joined.get(id) ?? id))
  const latest = (byId: ReadonlyMap<string, number>) => {
    const out = new Map<string, number>()
    for (const [id, at] of byId) out.set(real(id), Math.max(out.get(real(id)) ?? at, at))
    return out
  }
  const deleted = latest(book.deleted)
  for (const [id, at] of latest(book.restored)) {
    const again = deleted.get(id)
    if (!live.has(id) && (again === undefined || again < at)) {
      failures.push(`${id} was restored and is not there`)
    }
  }
  const given = new Map<string, { names: Set<string>; by: Set<number>; at: number; others: number[] }>()
  for (const [id, { names, by, at }] of book.renamed) {
    const one = given.get(real(id)) ?? { names: new Set<string>(), by: new Set<number>(), at, others: [] }
    for (const name of names) one.names.add(stem(name))
    for (const device of by) one.by.add(device)
    one.at = Math.min(one.at, at)
    one.others.push(...(book.touchedBy.get(id) ?? []), ...(book.touchedBy.get(real(id)) ?? []))
    given.set(real(id), one)
  }
  for (const [id, { names, by, at, others }] of given) {
    if (others.some((one) => !by.has(one)) || (deleted.get(id) ?? 0) > at) continue
    const entry = live.get(id)
    if (entry && !names.has(stem(entry.name))) failures.push(`${id} was renamed and is ${entry.name}`)
  }
  const everywhere = [...Object.values(account.texts), ...account.versions].join('\n')
  const kept = new Set(markersIn(everywhere))
  for (const marker of book.typed) {
    if (book.retired.has(marker) || book.lost.has(marker) || kept.has(marker)) continue
    failures.push(`${marker} was typed and is in no note and no version`)
  }
  const twice = insertedByBoth(classifications)
  for (const [id, text] of Object.entries(account.texts)) {
    const seen = new Set<string>()
    for (const marker of markersIn(text)) {
      if (seen.has(marker) && !twice.get(id)?.has(marker)) failures.push(`${marker} is in ${id} twice`)
      seen.add(marker)
    }
  }
  for (const one of classifications) {
    const verdict = diverge(one.base, one.local, one.remote, one.times, one.merged).verdict
    if ((verdict === 'diverged') !== one.held) {
      failures.push(`${one.id}: diverge says ${verdict} and the device ${one.held ? 'held' : 'did not hold'} it`)
    }
  }
  return failures
}

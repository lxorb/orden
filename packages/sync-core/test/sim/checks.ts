import { diverge } from '../../src/diverge'
import { edits } from '@orden/rooms/diff'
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
  restored: Set<string>
  deleted: Set<string>
  deletedLast: Set<string>
  joined: Map<string, string>
  named: Map<string, string>
  renamed: Map<string, Set<string>>
}
export function ledger(initial: Iterable<string>): Ledger {
  return {
    typed: new Set(),
    retired: new Set(),
    lost: new Set(),
    made: new Set(initial),
    copies: new Set(),
    restored: new Set(),
    deleted: new Set(),
    deletedLast: new Set(),
    joined: new Map(),
    named: new Map(),
    renamed: new Map(),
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
function insertedByBoth(classifications: readonly Classification[]): Map<string, Set<string>> {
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
  const unwanted = new Set([...book.deletedLast].map(real))
  for (const id of new Set([...book.restored].map(real))) {
    if (!live.has(id) && !unwanted.has(id)) failures.push(`${id} was restored and is not there`)
  }
  const given = new Map<string, Set<string>>()
  for (const [id, names] of book.renamed) {
    const first = real(id) === id ? undefined : book.named.get(real(id))
    const all = first === undefined ? [...names] : [...names, first]
    given.set(real(id), new Set([...(given.get(real(id)) ?? []), ...all.map(stem)]))
  }
  for (const entry of account.entries) {
    const first = book.named.get(entry.id)
    const names = given.get(entry.id) ?? new Set(first === undefined ? [] : [stem(first)])
    if (names.size && !names.has(stem(entry.name))) failures.push(`${entry.id} got the name ${entry.name} from nobody`)
  }
  const everywhere = [...Object.values(account.texts), ...account.versions].join('\n')
  const kept = new Set(markersIn(everywhere))
  for (const marker of book.typed) {
    if (book.retired.has(marker) || book.lost.has(marker) || kept.has(marker)) continue
    failures.push(`${marker} was typed and is in no note and no version`)
  }
  const twice = insertedByBoth(classifications)
  const broughtBack = (id: string, marker: string) => {
    const merges = classifications.flatMap(({ base, local, remote, ...one }) =>
      one.id === id && !one.held ? [[base, local, remote].map((text) => markersIn(text).includes(marker))] : [],
    )
    const deleted = merges.some(([was, mine, theirs]) => was && mine !== theirs)
    return deleted && merges.some(([was, mine, theirs]) => !was && mine && theirs)
  }
  const outOfItsLine = (id: string, marker: string) =>
    classifications.some(({ id: note, base, local, remote, held }) => {
      const at = base.indexOf(marker)
      if (real(note) !== id || held || at < 0) return false
      return [local, remote].some((side) => {
        const cuts = edits(base, side, 'semantic')
        const cut = (place: number) => cuts.some((edit) => edit.from <= place && edit.to > place)
        const leftOf = (ends: (place: number) => boolean) => {
          let [from, end] = [at, at]
          while (from > 0 && !ends(from - 1)) from--
          while (end < base.length && !ends(end)) end++
          const gone = cuts.map((edit) => Math.min(edit.to, end) - Math.max(edit.from, from))
          return gone.reduce((some, size) => some - Math.max(size, 0), end - from) / (end - from)
        }
        const line = leftOf((place) => base[place] === '\n')
        const joined = leftOf((place) => base[place] === '\n' && !cut(place))
        const releasedToo = cut(at)
        const editOutlivesDelete = line < 0.5 || joined < 0.5
        return markersIn(side).includes(marker) && (releasedToo || editOutlivesDelete)
      })
    })
  for (const [id, text] of Object.entries(account.texts)) {
    const seen = new Set<string>()
    for (const marker of markersIn(text)) {
      const known = twice.get(id)?.has(marker) ?? false
      if (seen.has(marker) && !known && !broughtBack(id, marker) && !outOfItsLine(id, marker))
        failures.push(`${marker} is in ${id} twice`)
      seen.add(marker)
    }
  }
  for (const one of classifications) {
    const verdict = diverge(one.base, one.local, one.remote, one.times).verdict
    if ((verdict === 'diverged') !== one.held) {
      failures.push(`${one.id}: diverge says ${verdict} and the device ${one.held ? 'held' : 'did not hold'} it`)
    }
  }
  return failures
}

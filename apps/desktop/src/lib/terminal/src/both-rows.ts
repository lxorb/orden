import type { TerminalKeys } from '@orden/contracts'
import { BY_ID, offeredHere, SHORTCUTS, shortcuts } from '../../shortcuts/src/api'
import { type Platform, parseCombination, showCombination } from '../../ui-kit/src/api'
import { type Both, bothOf, ON_THE_TERMINAL, wayOf } from './both'
import { shells, type Way } from './shells.svelte'

export interface BothRow {
  ids: string[]
  keys: string
  label: string
  says: string
  initial: Way
  locked: boolean
  mine: boolean
  still: string | null
}
function inTerminal(id: string): boolean {
  const entry = BY_ID.get(id)
  if (!entry) return false
  if (ON_THE_TERMINAL.has(id)) return true
  return entry.scope === 'app' && !!entry.run && offeredHere(entry)
}
const CANDIDATES = ['edit.find', ...SHORTCUTS.filter((one) => one.scope === 'app').map((one) => one.id)]
export function bothNow(): Both[] {
  const platform = shortcuts.platform
  return CANDIDATES.flatMap((id) => {
    if (!inTerminal(id)) return []
    const keys = parseCombination(shortcuts.keyFor(id) ?? '', platform)
    const both = keys ? bothOf(id, keys, platform) : null
    return both ? [both] : []
  })
}
const stemOf = (id: string) => id.replace(/(\.alt)?$/, '').replace(/-(\d+|ninth|left|right|up|down|next|previous)$/, '')
const labelOf = (id: string) => BY_ID.get(id)?.label() ?? id
function joined(parts: readonly string[]): string {
  const unique = [...new Set(parts)]
  if (unique.length > 3) return `${unique[0] ?? ''} to ${unique.at(-1) ?? ''}`
  return unique.join(', ')
}
function stillOn(id: string, taken: ReadonlySet<string>, platform: Platform): string | null {
  const label = labelOf(id)
  for (const one of SHORTCUTS) {
    if (one.id === id || taken.has(one.id) || !inTerminal(one.id) || one.label() !== label) continue
    const key = shortcuts.keyFor(one.id)
    if (key) return showCombination(key, platform)
  }
  return null
}
export function bothRows(): BothRow[] {
  const platform = shortcuts.platform
  const found = bothNow()
  const taken = new Set(found.map((one) => one.id))
  const groups = new Map<string, Both[]>()
  for (const one of found) {
    const stem = `${stemOf(one.id)} ${one.initial} ${String(one.rank)}`
    const members = groups.get(stem)
    if (members) members.push(one)
    else groups.set(stem, [one])
  }
  const shown = (id: string) => showCombination(shortcuts.keyFor(id) ?? '', platform)
  return [...groups.values()]
    .sort((a, b) => (a[0]?.rank ?? 0) - (b[0]?.rank ?? 0) || shown(a[0]?.id ?? '').localeCompare(shown(b[0]?.id ?? '')))
    .map((members): BothRow => {
      const [first] = members as [Both, ...Both[]]
      const keys = members.map((one) => shown(one.id))
      return {
        ids: members.map((one) => one.id),
        keys: keys.length > 3 ? `${keys[0] ?? ''} … ${keys.at(-1) ?? ''}` : keys.join(', '),
        label: joined(members.map((one) => labelOf(one.id))),
        says: joined(members.map((one) => one.says)),
        initial: first.initial,
        locked: members.some((one) => one.locked),
        mine: members.some((one) => shortcuts.changed(one.id)),
        still: members.length === 1 ? stillOn(first.id, taken, platform) : null,
      }
    })
}
export function keyOwner(id: string): Way | null {
  if (!inTerminal(id)) return null
  const platform = shortcuts.platform
  const keys = parseCombination(shortcuts.keyFor(id) ?? '', platform)
  const both = keys ? bothOf(id, keys, platform) : null
  return both ? wayOf(both, shells.ways) : null
}
export const terminalKeys: TerminalKeys = {
  owner: keyOwner,
  rows: bothRows,
  wayOf: (row) => (row.locked ? 'shell' : (shells.ways[row.ids[0] ?? ''] ?? row.initial)),
  give: (row, way) => {
    for (const id of row.ids) shells.setWay(id, way)
  },
  asksFirst: () => shells.asksFirst,
  setAsksFirst: (on) => shells.setAsksFirst(on),
}

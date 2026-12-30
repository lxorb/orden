import type { TerminalKeys } from '@orden/contracts'
import { nameFor, offeredHere, type Shortcut, SHORTCUTS, shortcuts } from '../../shortcuts/src/api'
import { parseCombination, showCombination } from '../../ui-kit/src/api'
import { type Both, bothOf, ON_THE_TERMINAL } from './both'
import { shells, type Way } from './shells.svelte'

export interface BothRow {
  ids: string[]
  keys: string
  label: string
  says: string
  initial: Way
  locked: boolean
}
const inTerminal = (one: Shortcut) =>
  ON_THE_TERMINAL.has(one.id) || (one.scope === 'app' && one.run && offeredHere(one))
const stemOf = (id: string) => id.replace(/(\.alt)?$/, '').replace(/-(\d+|ninth|left|right|up|down|next|previous)$/, '')
function joined(parts: readonly string[]): string {
  const unique = [...new Set(parts)]
  if (unique.length > 3) return `${unique[0] ?? ''} to ${unique.at(-1) ?? ''}`
  return unique.join(', ')
}
export function bothRows(): BothRow[] {
  const platform = shortcuts.platform
  const groups = new Map<string, Both[]>()
  for (const { id } of SHORTCUTS.filter(inTerminal)) {
    const keys = parseCombination(shortcuts.keyFor(id) ?? '', platform)
    const one = keys && bothOf(id, keys, platform)
    if (!one) continue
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
        label: joined(members.map((one) => nameFor(one.id))),
        says: joined(members.map((one) => one.says)),
        initial: first.initial,
        locked: members.some((one) => one.locked),
      }
    })
}
export const terminalKeys: TerminalKeys = {
  rows: bothRows,
  wayOf: (row) => (row.locked ? 'shell' : (shells.ways[row.ids[0] ?? ''] ?? row.initial)),
  give: (row, way) => {
    for (const id of row.ids) shells.setWay(id, way)
  },
  asksFirst: () => shells.asksFirst.on,
  setAsksFirst: (on) => shells.asksFirst.set(on),
}

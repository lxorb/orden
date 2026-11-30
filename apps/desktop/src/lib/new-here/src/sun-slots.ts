export interface Lined {
  line: string
}
export interface Slot<Kind extends Lined> {
  line: Kind['line']
  kinds: Kind[]
}
const HOMES: readonly string[] = ['notes', 'terminals', 'browser']

export function slotsOf<Kind extends Lined>(lines: readonly (readonly Kind[])[]): Slot<Kind>[] {
  const homed: (Slot<Kind> | null)[] = HOMES.map(() => null)
  const homeless: Slot<Kind>[] = []
  for (const line of lines) {
    const first = line[0]
    if (!first) continue
    const home = HOMES.indexOf(first.line)
    const slot = { line: first.line, kinds: [...line] }
    if (home < 0 || homed[home]) homeless.push(slot)
    else homed[home] = slot
  }
  const slots = [...homed.filter((one): one is Slot<Kind> => one !== null), ...homeless]
  const kept = slots.slice(0, HOMES.length)
  for (const extra of slots.slice(HOMES.length)) kept[HOMES.length - 1]?.kinds.push(...extra.kinds)
  return kept
}
export function countsOf<Kind extends Lined>(slots: readonly Slot<Kind>[]): number[] {
  return slots.map((slot) => slot.kinds.length)
}

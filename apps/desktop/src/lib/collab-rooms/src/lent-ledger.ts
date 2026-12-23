export type Clocks = ReadonlyMap<number, number>
export interface Ledger {
  readonly at: 'apart' | 'joined'
  readonly kept: Clocks
  readonly owed: boolean
}
export type LedgerEvent =
  | { is: 'typed' }
  | { is: 'heard'; has: Clocks }
  | { is: 'acked'; stored: Clocks; has: Clocks }
  | { is: 'met'; room: Clocks; reads: boolean }
  | { is: 'joined' }
export const APART: Ledger = { at: 'apart', kept: new Map(), owed: false }
const covers = (has: Clocks, wants: Clocks) => [...wants].every(([client, clock]) => (has.get(client) ?? 0) >= clock)
function grown(kept: Clocks, to: Clocks, has: Clocks): Clocks {
  const most = [...to].map(([client, clock]): [number, number] => [
    client,
    Math.max(kept.get(client) ?? 0, Math.min(clock, has.get(client) ?? 0)),
  ])
  return new Map([...kept, ...most])
}
export function next(ledger: Ledger, event: LedgerEvent): Ledger {
  const { at, kept, owed } = ledger
  switch (event.is) {
    case 'typed':
      return { ...ledger, owed: true }
    case 'heard':
      return { ...ledger, kept: grown(kept, event.has, event.has) }
    case 'acked': {
      const now = grown(kept, event.stored, event.has)
      return { ...ledger, kept: now, owed: owed && !(at === 'joined' && covers(now, event.has)) }
    }
    case 'met':
      return at === 'joined' && (!covers(event.room, kept) || (event.reads && owed)) ? APART : ledger
    case 'joined':
      return { ...ledger, at: 'joined' }
  }
}
export const settled = ({ at, owed }: Ledger): boolean => at === 'joined' && !owed

import { during, MINUTE } from './days'
import type { Minute } from './minutes'

const GAP = 5 * MINUTE
export interface Gap {
  from: number
  to: number
  kind: 'asleep' | 'off'
}
const numbers = (list: readonly Minute[], read: (one: Minute) => number | null | undefined): number[] =>
  list.flatMap((one) => {
    const value = read(one) ?? null
    return value === null ? [] : [value]
  })
const known = (minute: Minute): boolean =>
  [minute.cpu, minute.memory, minute.battery, minute.ac, minute.screen, minute.online, minute.boot].some(
    (one) => (one ?? null) !== null,
  )
export const sensesDevice = (minutes: readonly Minute[]): boolean => minutes.some(known)
export function gapsIn(minutes: readonly Minute[], from: number, to: number): Gap[] {
  const held = during(minutes, from, to).filter(known)
  const out: Gap[] = []
  for (const [index, one] of held.entries()) {
    const next = held[index + 1]
    if (!next) break
    const start = one.at + MINUTE
    if (next.at - start < GAP) continue
    const restarted = Math.abs((next.boot ?? 0) - (one.boot ?? 0)) > MINUTE && !!one.boot && !!next.boot
    out.push({ from: start, to: next.at, kind: restarted ? 'off' : 'asleep' })
  }
  return out
}
const mean = (values: number[]): number | null =>
  values.length ? values.reduce((sum, one) => sum + one, 0) / values.length : null
function summed(minutes: readonly Minute[]) {
  const levels = numbers(minutes, (one) => one.battery)
  const now = levels.at(-1)
  const least = (one: number, other: number) => Math.min(one, other)
  const most = (one: number, other: number) => Math.max(one, other)
  const lasting = (test: (one: Minute) => boolean) => minutes.filter(test).length * MINUTE
  return {
    battery: now === undefined ? null : { now, low: levels.reduce(least), high: levels.reduce(most) },
    onBattery: lasting((one) => one.ac === false),
    charging: lasting((one) => one.charging === true),
    cpu: mean(numbers(minutes, (one) => one.cpu)),
    memory: mean(numbers(minutes, (one) => one.memory)),
    screenOff: lasting((one) => one.screen === false),
    offline: lasting((one) => one.online === false),
  }
}
export type DeviceSlot = ReturnType<typeof summed> & { from: number }
export function deviceSum(minutes: readonly Minute[], from: number, to: number) {
  const gaps = gapsIn(minutes, from, to)
  const lasting = (kind: Gap['kind']) =>
    gaps.reduce((sum, one) => (one.kind === kind ? sum + one.to - one.from : sum), 0)
  return { ...summed(during(minutes, from, to)), asleep: lasting('asleep'), off: lasting('off') }
}
export function deviceSlots(minutes: readonly Minute[], from: number, to: number, size: number): DeviceSlot[] {
  return Array.from({ length: Math.max(1, Math.ceil((to - from) / size)) }, (_, index) => {
    const start = from + index * size
    return { from: start, ...summed(during(minutes, start, Math.min(start + size, to))) }
  })
}

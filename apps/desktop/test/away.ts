type InFront = (run: () => void, ms: number, owed?: () => boolean) => () => void

const phone = { away: false }
const held = new Set<() => void>()
const holding =
  (real: InFront): InFront =>
  (run, ms, owed) => {
    const due = () => {
      if (phone.away && !owed?.()) held.add(due)
      else run()
    }
    const stop = real(due, ms)
    return () => {
      stop()
      held.delete(due)
    }
  }
export function awayFrom<T extends { inFront: InFront; everyInFront: InFront }>(real: T): T {
  return { ...real, inFront: holding(real.inFront), everyInFront: holding(real.everyInFront) }
}
export function goesAway(): void {
  phone.away = true
}
export function comesBack(): void {
  phone.away = false
  for (const due of [...held]) {
    held.delete(due)
    due()
  }
}

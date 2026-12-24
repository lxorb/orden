import { backtracksWildly, patternCost } from '@orden/markdown/pattern-cost'
import { BasesError } from '../errors'
import { parseExpression } from './parse'

const LONGEST_VALUE = 1000
const MOST_STEPS = 2e8
const MOST_MS = 250
const MOST_STEPS_ONE = 1e6
const MOST_EVALUATING_MS = 500
const STEPS_A_LOOK = 4096
function onceEach(measure: (pattern: RegExp) => boolean): (pattern: RegExp) => boolean {
  const kept = new WeakMap<RegExp, boolean>()
  return (pattern) => {
    const known = kept.get(pattern) ?? measure(pattern)
    kept.set(pattern, known)
    return known
  }
}
const wildly = onceEach((pattern) => backtracksWildly(pattern.source, pattern.flags))
export const patternAllowed = onceEach((pattern) => {
  try {
    const { open, ways } = patternCost(pattern.source, pattern.flags)
    let steps = ways
    for (let one = 1; one <= open + 1 && steps <= MOST_STEPS; one++) steps *= LONGEST_VALUE / one
    return steps <= MOST_STEPS
  } catch {
    return false
  }
})
function firstIn(value: unknown, look: (one: unknown) => string | null): string | null {
  if (typeof value !== 'object' || value === null) return null
  for (const one of Object.values(value)) {
    const found = look(one)
    if (found !== null) return found
  }
  return null
}
export function refusedPattern(base: unknown): string | null {
  if (typeof base !== 'string') return firstIn(base, refusedPattern)
  if (!base.includes('/')) return null
  try {
    return refusedIn(parseExpression(base))
  } catch {
    return null
  }
}
function refusedIn(node: unknown): string | null {
  const { type, pattern, flags } = (node ?? {}) as { type?: unknown; pattern?: string; flags?: string }
  if (type !== 'regex' || pattern === undefined) return firstIn(node, refusedIn)
  return patternAllowed(new RegExp(pattern, flags)) ? null : `/${pattern}/`
}

function allowance(most: number) {
  let since = Number.NEGATIVE_INFINITY
  let spent = 0
  return {
    startsAt(now: number) {
      if (now - since < 1000 && now >= since) return
      since = now
      spent = 0
    },
    took(ms: number) {
      spent += Math.max(0, ms)
    },
    gone: () => spent >= most,
  }
}
const matching = allowance(MOST_MS)
const working = allowance(MOST_EVALUATING_MS)
let guarding = 0
export function underGuard<T>(guarded: boolean | undefined, run: () => T): T {
  if (!guarded) return run()
  guarding++
  try {
    return run()
  } finally {
    guarding--
  }
}
let refused = 0
function refuse(message: string): BasesError {
  refused++
  return new BasesError(message)
}
export function refusing<T>(run: () => T): { value: T; partial: boolean } {
  const before = refused
  const value = run()
  return { value, partial: refused > before }
}
export function readPattern<T>(pattern: RegExp, value: string, read: () => T): T {
  if (guarding ? value.length > LONGEST_VALUE || !patternAllowed(pattern) : wildly(pattern))
    throw refuse(`/${pattern.source}/ could take too long on this value`)
  if (!guarding) return read()
  const start = performance.now()
  matching.startsAt(start)
  if (matching.gone()) throw refuse(`/${pattern.source}/ has run for long enough`)
  try {
    return read()
  } finally {
    matching.took(performance.now() - start)
  }
}
let evaluating = false
let stepsOne = 0
let stepsUnseen = 0
let lookedAt = 0
export function evaluation<T, A>(run: (arg: A) => T, arg: A, weigh: (made: T) => void): T {
  if (guarding === 0 || evaluating) return run(arg)
  lookedAt = performance.now()
  working.startsAt(lookedAt)
  stepsOne = 0
  evaluating = true
  try {
    const made = run(arg)
    weigh(made)
    return made
  } finally {
    evaluating = false
  }
}
export function spend(steps: number): void {
  if (guarding === 0 || !evaluating) return
  const tooLong = 'This takes too long to answer'
  if (!(stepsOne + steps <= MOST_STEPS_ONE)) throw refuse(tooLong)
  stepsOne += steps
  stepsUnseen += steps
  if (stepsUnseen >= STEPS_A_LOOK) {
    stepsUnseen = 0
    const now = performance.now()
    working.took(now - lookedAt)
    lookedAt = now
  }
  if (working.gone()) throw refuse(tooLong)
}
export const spendText = (length: number): void => spend(length / 16)

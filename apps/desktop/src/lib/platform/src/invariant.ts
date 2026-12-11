import { log } from './log'
import { invoke, isDesktop } from './tauri'

type Literal<N extends string> = Record<never, never> extends Record<N, true> ? never : N

const said = new Set<string>()
export function stands<N extends string>(holds: boolean, name: Literal<N>): boolean {
  if (holds) return true
  if (import.meta.env.DEV) throw new Error(`invariant broken: ${name}`)
  if (said.has(name)) return false
  said.add(name)
  if (isDesktop) void invoke('crash_report_invariant', { name }).catch(() => undefined)
  else log('error', `invariant broken: ${name}`)
  return false
}

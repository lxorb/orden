import { log } from './log'
import { invoke, isDesktop } from './tauri'

const said = new Set<string>()
export function stands(holds: boolean, name: string): boolean {
  if (holds) return true
  if (import.meta.env.DEV) throw new Error(`invariant broken: ${name}`)
  if (said.has(name)) return false
  said.add(name)
  if (isDesktop) void invoke('crash_report_invariant', { name }).catch(() => undefined)
  else log('error', `invariant broken: ${name}`)
  return false
}

import { log } from './log'
import { invoke, isDesktop } from './tauri'

export type Invariant =
  | 'a kept space has an index this build can read'
  | 'a layer is hidden only by itself or by leaving'
  | 'a write names its place plainly'
  | 'everything over a web page that shows is a layer'
  | 'one answer at a time in a chat'
  | 'one object for each chat'
const said = new Set<string>()
export function stands(holds: boolean, name: Invariant, seen = ''): boolean {
  if (holds) return true
  const broken = `invariant broken: ${name}${seen && `, but for ${seen}`}`
  if (!said.has(broken)) {
    said.add(broken)
    log('error', broken)
    if (isDesktop) void invoke('crash_report_invariant', { name }).catch(() => undefined)
    else console.error(broken)
  }
  if (import.meta.env.DEV) throw new Error(broken)
  return false
}

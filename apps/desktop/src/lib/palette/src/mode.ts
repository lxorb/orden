import { KeptText } from '../../platform/src/api'

export type PaletteMode = 'everything' | 'commands' | 'headings' | 'line' | 'hosts'
export const SCOPE_KEY = 'orden:palette-scope'
export const scope = new KeptText<'all' | 'here'>(SCOPE_KEY, (text) => (text === 'here' ? 'here' : 'all'))
const MARKS: Record<string, PaletteMode> = { '>': 'commands', '#': 'headings', ':': 'line' }
export function modeOf(query: string): { mode: PaletteMode; term: string } {
  const ssh = /^ssh\s+/i.exec(query)
  const mode = ssh ? 'hosts' : MARKS[query.charAt(0)]
  return { mode: mode ?? 'everything', term: query.slice(ssh?.[0].length ?? (mode ? 1 : 0)).trim() }
}
export function lineAsked(term: string, lines: number): number | null {
  if (!/^\d+$/.test(term) || lines < 1) return null
  return Math.min(Math.max(Number(term), 1), lines) - 1
}

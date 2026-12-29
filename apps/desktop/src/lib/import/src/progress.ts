import type { Trouble } from './plan'

export type Phase = 'reading' | 'writing' | 'done' | 'failed'
export type RowKind = 'notes' | 'files' | 'skipped' | 'failed'
export interface Row {
  kind: RowKind
  path: string
  why?: string
}
const READING = 0.4
export function overall(phase: Phase, done: number, total: number): number {
  const part = total > 0 ? Math.min(1, done / total) : 0
  if (phase === 'reading') return READING * part
  return phase === 'writing' ? READING + (1 - READING) * part : phase === 'done' ? 1 : 0
}
export function timeLeft(elapsed: number, fraction: number): string | null {
  if (fraction < 0.05 || elapsed < 1500 || fraction >= 1) return null
  const seconds = Math.max(1, Math.round(((elapsed / fraction) * (1 - fraction)) / 1000))
  if (seconds < 60) return `About ${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'} remaining`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `About ${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'} remaining`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const said = `About ${String(hours)} ${hours === 1 ? 'hour' : 'hours'}`
  return rest ? `${said} and ${String(rest)} ${rest === 1 ? 'minute' : 'minutes'} remaining` : `${said} remaining`
}
export interface Tally {
  notes: number
  files: number
  skipped: number
  failed: number
}
export function tallied(rows: readonly Row[]): Tally {
  const tally: Tally = { notes: 0, files: 0, skipped: 0, failed: 0 }
  for (const row of rows) tally[row.kind] += 1
  return tally
}
export const failedRows = (troubles: readonly Trouble[]): Row[] => troubles.map((one) => ({ kind: 'failed', ...one }))
export const skippedRows = (paths: readonly string[]): Row[] => paths.map((path) => ({ kind: 'skipped', path }))
export const lostRows = (lost: readonly string[]): Row[] =>
  lost.map((said) => ({ kind: 'skipped', path: '', why: said }))
export interface Asked {
  from: string
  where: string | null
  into: string
  rows: readonly Row[]
}
const plural = (count: number, one: string, many = `${one}s`) => `${String(count)} ${count === 1 ? one : many}`
const listed = (row: Row) => (row.path ? `- ${row.path}${row.why ? `: ${row.why}` : ''}` : `- ${row.why ?? ''}`)
export function fixPrompt(asked: Asked): string {
  const tally = tallied(asked.rows)
  const failed = asked.rows.filter((row) => row.kind === 'failed')
  const skipped = asked.rows.filter((row) => row.kind === 'skipped')
  const where = asked.where ? ` (${asked.where})` : ''
  const lost = [
    skipped.length ? `${plural(skipped.length, 'file')} ${skipped.length === 1 ? 'was' : 'were'} skipped` : '',
    failed.length ? `${String(failed.length)} failed` : '',
  ].filter(Boolean)
  const lines = [
    `I am importing ${asked.from}${where} into “${asked.into}” in Orden.`,
    `${plural(tally.notes, 'note')} and ${plural(tally.files, 'other file')} were imported. ${lost.join(' and ')}.`,
  ]
  if (failed.length) lines.push('', 'These files failed:', ...failed.map(listed))
  if (skipped.length) lines.push('', 'These files were skipped:', ...skipped.map(listed))
  lines.push('', 'Fix these files in the source so Orden can import them, or tell me why they can’t be imported.')
  return lines.join('\n')
}
export function tabName(phase: Phase, fraction: number, failed: number): string {
  if (phase === 'done') return failed ? `${String(failed)} failed` : 'Import finished'
  if (phase === 'failed') return 'Import failed'
  return `Importing ${String(Math.round(fraction * 100))}%`
}

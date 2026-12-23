import { answer, cellValue, groupName } from '../answer'
import { BasesError } from '../errors'
import type { Answer, Base, Context, Row, Value } from '../types'
import { AgentError, type TaskOut, taskOut } from './tasks'

function answered(base: Base, view: string | undefined, rows: readonly Row[], context: Context): Answer {
  try {
    return answer(base, view, rows, context)
  } catch (error) {
    if (error instanceof BasesError) throw new AgentError('bad_arguments', error.message)
    throw error
  }
}
export function plainValue(value: Value): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(plainValue)
  if ('kind' in value) {
    if (value.kind === 'date' && typeof value.iso === 'string') {
      if (typeof value.time !== 'string') return value.iso
      return `${value.iso} ${value.time}${typeof value.zone === 'string' ? value.zone : ''}`
    }
    if (value.kind === 'link' && typeof value.target === 'string') return value.target
    if (value.kind === 'duration' && typeof value.ms === 'number') return `${Math.round(value.ms / 60_000)}m`
  }
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, plainValue(one as Value)]))
}
interface NoteOut {
  path: string
  space: string
  [column: string]: unknown
}
interface QueryOut {
  total: number
  groups: { key: string; rows: (TaskOut | NoteOut)[]; summaries?: Record<string, unknown> }[]
  summaries?: Record<string, unknown>
}
export function queryBase(
  base: Base,
  view: string | undefined,
  rows: readonly Row[],
  context: Context,
  limit = 200,
): QueryOut {
  const answer = answered(base, view, rows, context)
  const chosen = view === undefined ? base.views[0] : (base.views.find((one) => one.name === view) ?? base.views[0])
  const columns = chosen?.order ?? []
  let left = Math.min(Math.max(1, Math.floor(limit)), 1000)
  const rowOut = (row: Row): TaskOut | NoteOut => {
    if (row.kind === 'task') return taskOut(row)
    const values: Record<string, unknown> = {}
    if (columns.length) {
      for (const column of columns) values[column] = plainValue(cellValue(base, column, row, context))
    } else {
      for (const [key, value] of Object.entries(row.note)) values[key] = plainValue(value)
    }
    return { ...values, path: row.path, space: row.space }
  }
  const summed = (summaries: Record<string, Value>) =>
    Object.keys(summaries).length
      ? Object.fromEntries(Object.entries(summaries).map(([key, one]) => [key, plainValue(one)]))
      : undefined
  const groups = answer.groups.map((group) => {
    const taken = group.rows.slice(0, Math.max(0, left))
    left -= taken.length
    const summaries = summed(group.summaries)
    return {
      key: groupName(group.key),
      rows: taken.map(rowOut),
      ...(summaries ? { summaries } : {}),
    }
  })
  const summaries = summed(answer.summaries)
  return { total: answer.total, groups, ...(summaries ? { summaries } : {}) }
}

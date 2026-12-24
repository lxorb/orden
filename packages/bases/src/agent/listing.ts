import { answer, cellValue, groupName } from '../answer'
import { BasesError } from '../errors'
import { isDate, isDuration, isLink, text } from '../expr/runtime'
import { mapped, type Plain } from '../plain'
import type { Answer, Base, Context, Row, Value } from '../types'
import { viewNamed } from './bases'
import { AgentError } from './error'
import { taskOut } from './tasks'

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
  if (isDate(value)) return text(value)
  if (isLink(value)) return value.target
  if (isDuration(value)) return `${Math.round(value.ms / 60_000)}m`
  return mapped(value as Record<string, Value>, plainValue)
}
interface QueryOut {
  total: number
  groups: { key: string; rows: Plain[]; summaries?: Plain }[]
  summaries?: Plain
}
const summed = (summaries: Record<string, Value>): { summaries?: Plain } =>
  Object.keys(summaries).length ? { summaries: mapped(summaries, plainValue) } : {}
export function queryBase(
  base: Base,
  view: string | undefined,
  rows: readonly Row[],
  context: Context,
  limit = 200,
): QueryOut {
  const columns = viewNamed(base, view)?.order ?? []
  const { groups, total, summaries } = answered(base, view, rows, context)
  let left = Math.min(Math.max(1, Math.floor(limit)), 1000)
  const rowOut = (row: Row): Plain => {
    if (row.kind === 'task') return taskOut(row)
    const values = columns.length
      ? Object.fromEntries(columns.map((column) => [column, cellValue(base, column, row, context)]))
      : row.note
    return { ...mapped(values, plainValue), path: row.path, space: row.file.space }
  }
  return {
    total,
    groups: groups.map((group) => {
      const taken = group.rows.slice(0, left)
      left -= taken.length
      return { key: groupName(group.key), rows: taken.map(rowOut), ...summed(group.summaries) }
    }),
    ...summed(summaries),
  }
}

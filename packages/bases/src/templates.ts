import { writeProperty } from '@orden/markdown/property-edits'
import { addDays, addMonths, dayNumber, formatDate, fromDayNumber } from './dates'
import { scalarValue } from './note-values'
import { mapped } from './plain'
import { nextDate, parseRule, PERIOD_DAYS } from './recurrence'
import type { Value } from './types'

export interface Filling {
  title: string
  today: string
  time: string
}
function shifted(today: string, by: string): string {
  const amount = Number(by.slice(0, -1))
  if (/[My]$/.test(by)) return addMonths(today, by.endsWith('y') ? amount * 12 : amount)
  return addDays(today, by.endsWith('w') ? amount * 7 : amount)
}
const PLACEHOLDER = /\{\{\s*(title|date|time)\s*([+-]\d+[dwMy])?\s*(?::([^}]*))?\}\}/g
export const fillTemplate = (text: string, filling: Filling): string =>
  text.replace(PLACEHOLDER, (_written, name: string, by = '+0d', format = '') => {
    if (name === 'title') return filling.title
    const iso = shifted(filling.today, String(by))
    const asked = String(format).trim()
    if (asked) return formatDate({ kind: 'date', iso, time: `${filling.time}:00` }, asked)
    return name === 'time' ? filling.time : iso
  })
export const filledValues = (set: Record<string, string>, filling: Filling): Record<string, Value> =>
  mapped(set, (words) => scalarValue(fillTemplate(words, filling)))
const TEMPLATE_KEYS = ['repeat', 'made', 'folder'] as const
export function withoutTemplateKeys(text: string): string {
  let out = text
  for (const key of TEMPLATE_KEYS) {
    const edit = writeProperty(out, key, null)
    if (edit) out = out.slice(0, edit.from) + edit.insert + out.slice(edit.to)
  }
  return out.replace(/^---\r?\n---\r?\n(\r?\n)?/, '')
}
function dayIn(value: Value | undefined): string | null {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
  if (value && typeof value === 'object' && !Array.isArray(value) && value.kind === 'date')
    return typeof value.iso === 'string' ? value.iso : null
  return null
}
const MOST_MISSED = 400
export function repeatDue(note: Record<string, Value>, today: string): { day: string; missed: string[] } | null {
  const said = note.repeat
  if (typeof said !== 'string') return null
  const rule = parseRule(said.replace(/^🔁\s*/u, ''))
  if (!rule) return null
  const made = dayIn(note.made) ?? addDays(today, -1)
  const reach = dayNumber(today) - (MOST_MISSED + 1) * PERIOD_DAYS[rule.unit] * rule.every
  const days: string[] = []
  for (let after = dayNumber(made) < reach ? fromDayNumber(reach) : made; ;) {
    const next = nextDate(rule, made, after)
    if (next === null || next > today) break
    days.push(next)
    after = next
  }
  const day = days.pop()
  return day === undefined ? null : { day, missed: days.slice(-MOST_MISSED) }
}

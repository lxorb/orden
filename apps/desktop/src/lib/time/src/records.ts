import { nameOf, shownName } from '../../platform/src/api'
import { nearestAccent, ownColour } from '../../theme/src/api'
import { LONGEST_PICTURE, readIcon, readTint } from '../../ui-kit/src/api'

const LONGEST_NAME = 80
const LONGEST_NOTE = 1000
const MOST_TAGS = 12
const LONGEST_TAG = 40
export interface Activity {
  id: string
  name: string
  tint: string | null
  icon: string | null
  parent: string | null
  archived: boolean
  order: number
}
export type Lane = 'app' | 'site' | 'space' | 'tab'
export const LANES: readonly Lane[] = ['app', 'site', 'space', 'tab']
type Source = 'manual' | 'timer' | Lane
const SOURCES: readonly Source[] = ['manual', 'timer', ...LANES]
export interface Span {
  id: string
  start: number
  end: number | null
  activity: string | null
  tags: string[]
  note: string
  source: Source
  place: string | null
  label: string | null
  device: string | null
}
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const textOr = (value: unknown, longest: number, otherwise = ''): string =>
  typeof value === 'string' ? value.slice(0, longest) : otherwise
const idOr = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null
function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const one of value as unknown[]) {
    const tag = typeof one === 'string' ? one.trim().slice(0, LONGEST_TAG) : ''
    if (tag && !out.includes(tag)) out.push(tag)
    if (out.length === MOST_TAGS) break
  }
  return out
}
export const placeLabel = (label: string | null, key: string): string => shownName(label ?? nameOf(key))
export const activityName = (name: string): string => name.trim().slice(0, LONGEST_NAME).trim()
export function iconOf(value: unknown): string | null {
  const said = typeof value === 'string' ? value.trim() : ''
  return said && said.length <= LONGEST_PICTURE && readIcon(said) ? said : null
}
export function activityOf(id: string, value: Record<string, unknown>): Activity | null {
  const name = typeof value.name === 'string' ? activityName(value.name) : ''
  if (!name) return null
  return {
    id,
    name,
    tint: ownColour(value.colour) ?? readTint(typeof value.tint === 'string' ? value.tint : null),
    icon: iconOf(value.icon),
    parent: idOr(value.parent),
    archived: value.archived === true,
    order: isTime(value.order) ? value.order : 0,
  }
}
export function spanOf(id: string, value: Record<string, unknown>): Span | null {
  if (!isTime(value.start)) return null
  const end = value.end ?? null
  if (end !== null && (!isTime(end) || end < value.start)) return null
  return {
    id,
    start: value.start,
    end,
    activity: idOr(value.activity),
    tags: tagsOf(value.tags),
    note: textOr(value.note, LONGEST_NOTE),
    source: SOURCES.find((one) => one === value.source) ?? 'manual',
    place: textOr(value.place ?? value.space ?? value.site, 253) || null,
    label: textOr(value.label, LONGEST_NAME) || null,
    device: idOr(value.device),
  }
}
export function activityValue(activity: Activity): Record<string, unknown> {
  const colour = ownColour(activity.tint)
  return {
    name: activityName(activity.name),
    tint: colour ? nearestAccent(colour) : activity.tint,
    ...(colour && { colour }),
    icon: iconOf(activity.icon),
    parent: activity.parent,
    archived: activity.archived,
    order: activity.order,
  }
}
export const spanValue = (span: Span): Record<string, unknown> => ({
  start: span.start,
  end: span.end,
  activity: span.activity,
  tags: span.tags,
  note: span.note.slice(0, LONGEST_NOTE),
  source: span.source,
  place: span.place,
  label: span.label,
  device: span.device,
})
export interface Rule {
  id: string
  activity: string
  lane: Lane
  place: string
}
export function ruleOf(id: string, value: Record<string, unknown>): Rule | null {
  const activity = idOr(value.activity)
  const old = typeof value.space === 'string' ? 'space' : typeof value.site === 'string' ? 'site' : null
  const lane = LANES.find((one) => one === value.lane) ?? old
  const place = textOr(value.place ?? (lane ? value[lane] : null), 253)
  if (!activity || !lane || !place) return null
  return { id, activity, lane, place }
}
export const ruleValue = (rule: Rule): Record<string, unknown> => ({
  activity: rule.activity,
  lane: rule.lane,
  place: rule.place,
})
export function recordingOf(value: Record<string, unknown> | null | undefined): boolean {
  if (!value) return true
  if (typeof value.on === 'boolean') return value.on
  return value.spaces !== false || value.sites !== false
}
export type Per = 'day' | 'week'
export interface Goal {
  id: string
  activity: string
  per: Per
  ms: number
}
export const goalId = (activity: string, per: Per): string => `${per}-${activity}`.slice(0, 64)
export function goalOf(id: string, value: Record<string, unknown>): Goal | null {
  const activity = idOr(value.activity)
  const per = value.per === 'week' ? 'week' : value.per === 'day' ? 'day' : null
  if (!activity || !per || !isTime(value.ms) || value.ms <= 0) return null
  return { id, activity, per, ms: value.ms }
}
export const goalValue = (goal: Goal): Record<string, unknown> => ({
  activity: goal.activity,
  per: goal.per,
  ms: goal.ms,
})

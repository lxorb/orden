import { MENTIONS_ONLY_PAST } from './limits'
import type { Mention, Notify, Who } from './types'

export interface Hours {
  days: number[]
  from: number
  to: number
}
export interface Hush {
  hours: Hours | null
  dndUntil: number | null
}
export interface Heard {
  author: Who
  body: string
  mentions: readonly Mention[]
  repliesTo?: Who | null
}
export interface Hearing {
  notify: Notify | null
  mutedUntil: number | null
  members: number
}
export interface Moment {
  now: number
  day: number
  minute: number
}
export interface Asked {
  me: Who
  message: Heard
  chat: Hearing
  hush: Hush
  moment: Moment
  active: boolean
  seen: boolean
}
export type Ping = 'show' | 'own' | 'seen' | 'muted' | 'level' | 'dnd' | 'hours'
export type Call = 'name' | 'everyone' | 'here' | 'reply'
export const MUTED_FOR_GOOD = Number.MAX_SAFE_INTEGER
export const DESKTOP_ACTIVE_WITHIN = 2 * 60 * 1000
const DAY_MINUTES = 24 * 60
export const levelOf = (notify: Notify | null, members: number): Notify =>
  notify ?? (members > MENTIONS_ONLY_PAST ? 'mentions' : 'all')
export const isMuted = (mutedUntil: number | null, now: number): boolean => mutedUntil !== null && mutedUntil > now
export function callOf(message: Heard, me: Who, active: boolean): Call | null {
  if (message.mentions.includes(me)) return 'name'
  if (message.mentions.includes('everyone')) return 'everyone'
  if (active && message.mentions.includes('here')) return 'here'
  return message.repliesTo === me ? 'reply' : null
}
export function inHours(hours: Hours | null, moment: Moment): boolean {
  if (!hours) return true
  const { days, from, to } = hours
  if (from === to) return days.includes(moment.day)
  if (from < to) return days.includes(moment.day) && moment.minute >= from && moment.minute < to
  const yesterday = (moment.day + 6) % 7
  return (days.includes(moment.day) && moment.minute >= from) || (days.includes(yesterday) && moment.minute < to)
}
export function decide(asked: Asked): Ping {
  const { me, message, chat, hush, moment } = asked
  if (message.author === me) return 'own'
  if (asked.seen) return 'seen'
  if (isMuted(chat.mutedUntil, moment.now)) return 'muted'
  const level = levelOf(chat.notify, chat.members)
  if (level === 'nothing') return 'level'
  if (level === 'mentions' && callOf(message, me, asked.active) === null) return 'level'
  if (hush.dndUntil !== null && hush.dndUntil > moment.now) return 'dnd'
  return inHours(hush.hours, moment) ? 'show' : 'hours'
}
export const owesPush = (ping: Ping, desktopActive: boolean): boolean => ping === 'show' && !desktopActive
export function isHours(value: unknown): value is Hours {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { days, from, to } = value as Record<string, unknown>
  const minute = (one: unknown) => typeof one === 'number' && Number.isInteger(one) && one >= 0 && one < DAY_MINUTES
  return (
    Array.isArray(days) &&
    days.every((one) => typeof one === 'number' && Number.isInteger(one) && one >= 0 && one <= 6) &&
    new Set(days).size === days.length &&
    minute(from) &&
    minute(to)
  )
}

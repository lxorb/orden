import type { Hours } from './notify'
import { isChatId } from './pointer'
import type { Who } from './types'

export type ChatPushReason = 'mention' | 'reply' | 'direct' | 'all' | 'reminder'
export interface ChatPush {
  kind: 'chat'
  v: '1'
  id: string
  title: string
  body: string
  chat: string
  space: string
  message: string
  seq: string
  at: string
  from: Who
  reason: ChatPushReason
  text: 'yes' | 'no'
  to?: string
  parent?: string
}
export const LONGEST_PUSH_TEXT = 240
const PREFIX = 'orden-chat://chat/'
const MESSAGE = /^[0-9A-Za-z_-]{1,64}$/
export function pushText(body: string): string {
  const line = body.replace(/\s+/g, ' ').trim()
  const letters = Array.from(new Intl.Segmenter().segment(line), (one) => one.segment)
  if (letters.length <= LONGEST_PUSH_TEXT) return line
  return `${letters.slice(0, LONGEST_PUSH_TEXT - 1).join('')}…`
}
export function chatPushLinkOf(url: string): { chat: string; message?: string; as?: string; parent?: string } | null {
  if (!url.startsWith(PREFIX)) return null
  const [chat, query, ...rest] = url.slice(PREFIX.length).split('?')
  if (rest.length > 0 || !isChatId(chat)) return null
  if (query === undefined) return { chat }
  const asked = new URLSearchParams(query)
  const message = asked.get('message')
  const as = asked.get('as')
  const parent = asked.get('parent')
  if (message === null) return { chat }
  if (!MESSAGE.test(message) || [as, parent].some((one) => one !== null && !MESSAGE.test(one))) return null
  return { chat, message, ...(as === null ? {} : { as }), ...(parent === null ? {} : { parent }) }
}
export interface PushQuiet {
  hours: Hours | null
  dndUntil: number | null
  previews: boolean
  sound: boolean
}

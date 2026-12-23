import type { Event, FileRef, Message, Meta, Notify, Poll, Post, Preview, Role, Who } from '@orden/chats'
import type { Refusal } from '@orden/chats/wire'

export interface Shown extends Message {
  sending: boolean
  refused: Refusal | null
}
export interface ChatEntry {
  id: string
  space: string
  root: string | null
  path: string | null
  file?: string | null
  name: string | null
  role: Role
  members: number
  lastSeq: number
  lastAt: number | null
  lastBy: Who | null
  readSeq: number
  unread: number
  mentions: number
  notify: Notify | null
  mutedUntil: number | null
  meta: Meta
  category?: string | null
  place?: number | null
}
export interface ChatMember {
  who: Who
  name: string | null
  role: Role
}
export interface Presence {
  here: readonly Who[]
  typing: readonly { who: Who; parent?: string }[]
}
export interface Filed {
  readonly id: string
  readonly ref: FileRef
}
export interface Draft {
  body: string
  message?: string
  parent?: string
  quote?: string
  files?: readonly Filed[]
  sent?: readonly FileRef[]
  poll?: Poll
  preview?: Preview
  alsoToChat?: boolean
  via?: { agent: string }
  account: string | null
  from?: string
  sendAt?: number
}
type Unnamed<E extends Event> = E extends Event ? Omit<E, 'id'> : never
export type Act = Unnamed<Exclude<Event, { kind: 'post' | 'schedule' }>> | ({ kind: 'post' } & Omit<Draft, 'account'>)
export const draftKeyOf = (chat: string, parent?: string): string => (parent ? `${chat}/${parent}` : chat)
export const editKeyOf = (chat: string, message: string): string => `${chat}/edit/${message}`
export const pollKeyOf = (chat: string): string => `${chat}/poll/`
export const isProse = (key: string): boolean => !/\/(edit|poll)\//.test(key)
export function joined(before: string, text: string): string {
  if (!before) return text
  return before === text || before.endsWith(`\n\n${text}`) ? before : `${before}\n\n${text}`
}
export const without = (gone: string, words: string): string =>
  words.startsWith(gone) ? words.slice(gone.length) : words
export const postIn = (event: Event): Post | null =>
  event.kind === 'post' ? event : event.kind === 'schedule' ? event.post : null
export const postedIn = (event: Event): string | null => postIn(event)?.message ?? null
export function asPost(event: Event): Post | null {
  const { id } = event
  if (event.kind === 'edit')
    return { kind: 'post', id, message: id, body: event.body, ...(event.files ? { files: event.files } : {}) }
  if (event.kind === 'meta') return event.topic ? { kind: 'post', id, message: id, body: event.topic } : null
  return postIn(event)
}
export class OtherAccount extends Error {
  constructor() {
    super('written as another account')
  }
}
export interface Scheduled {
  id: string
  sendAt: number
  post: Post
}
export interface HistoryAsk {
  limit: number
  before?: number
  after?: number
  around?: string
  parent?: string
}
export interface Offer {
  chat: string
  parent?: string
  note?: string
}
export interface Hit {
  chat: string
  message: Message
}

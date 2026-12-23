import type { Event, FileRef, Message, Meta, Notify, Poll, Post, Preview, Role, SearchQuery, Who } from '@orden/chats'
import type { ChatCategory, Refusal } from '@orden/chats/wire'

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
export interface Draft {
  body: string
  message?: string
  parent?: string
  quote?: string
  files?: FileRef[]
  poll?: Poll
  preview?: Preview
  alsoToChat?: boolean
  via?: { agent: string }
  account: string | null
  kept?: boolean
}
export const draftKeyOf = (chat: string, parent?: string): string => (parent ? `${chat}/${parent}` : chat)
export const editKeyOf = (chat: string, message: string): string => `${chat}/edit/${message}`
export function joined(before: string, text: string): string {
  if (!before) return text
  return before === text || before.endsWith(`\n\n${text}`) ? before : `${before}\n\n${text}`
}
export const postedIn = (event: Event): string | null =>
  event.kind === 'post' ? event.message : event.kind === 'schedule' ? event.post.message : null
export class OtherAccount extends Error {
  constructor() {
    super('written as another account')
  }
}
export function unlessOtherAccount(error: unknown): void {
  if (!(error instanceof OtherAccount)) throw error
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
export interface MessageList {
  readonly messages: readonly Shown[]
  readonly pending: readonly Shown[]
  readonly atStart: boolean
  readonly atEnd: boolean
  readonly loading: boolean
  watch(listener: () => void): () => void
}
export interface RepliesView extends MessageList {
  readonly parent: Shown | null
  close(): void
}
export interface ChatView extends MessageList {
  readonly chat: string
  readonly entry: ChatEntry | null
  readonly meta: Meta
  readonly role: Role | null
  readonly members: readonly ChatMember[]
  readonly presence: Presence
  readonly lineAt: number
  older(): Promise<void>
  newer(): Promise<void>
  jump(message: string): Promise<boolean>
  latest(): Promise<void>
  replies(parent: string): RepliesView
  read(seq: number): void
  markUnread(seq: number): void
  typed(parent?: string): void
  close(): void
}
export interface Chats {
  readonly list: readonly ChatEntry[]
  readonly ready: boolean
  readonly accountId: string | null
  readonly me: Who | null
  readonly blocked: readonly Who[]
  hides(who: Who | null): boolean
  block(who: Who): Promise<boolean>
  unblock(who: Who): Promise<boolean>
  report(chat: string, about: { message?: string; who?: Who }, reason: string): Promise<boolean>
  watch(listener: () => void): () => void
  heard(listener: (chat: string, messages: readonly Message[]) => void): () => void
  entry(chat: string): ChatEntry | null
  message(chat: string, id: string): Promise<Message | null>
  markRead(chat: string, seq: number): Promise<void>
  open(chat: string): ChatView
  send(chat: string, event: Event): Promise<void>
  post(chat: string, draft: Draft): Promise<string>
  schedule(chat: string, draft: Draft, sendAt: number): Promise<string>
  scheduled(chat: string): Promise<Scheduled[]>
  edit(chat: string, message: string, body: string, files?: FileRef[]): Promise<void>
  remove(chat: string, message: string): Promise<void>
  react(chat: string, message: string, emoji: string, on: boolean, account: string | null): Promise<void>
  pin(chat: string, message: string, on: boolean): Promise<void>
  vote(chat: string, message: string, answers: number[], close?: boolean): Promise<void>
  setMeta(chat: string, meta: Partial<Meta>): Promise<void>
  unsend(chat: string): Promise<string | null>
  retry(chat: string, message: string): Promise<void>
  discard(chat: string, message: string): Promise<void>
  notifyFor(chat: string, notify: Notify | null, mutedUntil: number | null): Promise<void>
  members(chat: string): Promise<ChatMember[]>
  search(query: string, chat?: string): Promise<Hit[]>
  parse(query: string): SearchQuery
  linking(names: readonly string[]): Promise<Hit[]>
  history(chat: string, ask: HistoryAsk): Promise<Message[]>
  draft(chat: string): string
  keepDraft(chat: string, text: string): void
  offer(chat: string, text: string, more?: { parent?: string; note?: string }): void
  offers(listener: (offer: Offer) => void): () => void
  takeOffer(chat: string, parent?: string): Offer | null
  noteReach(chat: string, path: string): Promise<{ missing: ChatMember[]; share: boolean } | null>
  shareNote(chat: string, path: string): Promise<boolean>
  upload(bytes: Uint8Array): Promise<string | null>
  fileBlob(chat: string, hash: string): Promise<Blob | null>
  fileUrl(chat: string, hash: string): Promise<string | null>
  readonly fileEpoch: number
  preview(url: string): Promise<Preview | null>
  make(folder: string, name: string): Promise<string | null>
  chatAt(path: string): Promise<string | null>
  readonly categories: readonly ChatCategory[]
  makeCategory(space: string, name: string): Promise<string | null>
  changeCategory(id: string, change: { name?: string; place?: number }): Promise<boolean>
  dropCategory(id: string): Promise<boolean>
  fileChat(chat: string, category: string | null, place: number | null): Promise<boolean>
}

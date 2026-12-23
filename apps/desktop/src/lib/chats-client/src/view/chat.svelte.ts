import type { FileRef, Member, Message, Post, Who } from '@orden/chats'
import { chatLink } from '@orden/chats/links'
import { copyText } from '../../../ui-controls/src/api'
import { host } from './host'
import { chatsView } from './chats-view.svelte'
import { type ChatEntry, type ChatView, type Draft, type Shown, unlessOtherAccount } from '../shapes'
import { trimmed } from './compose'
import { type Item, rowsOf } from './rows'
import { quickReactions } from './quick-reactions.svelte'
import { saved } from './saved.svelte'
import { store } from './source.svelte'
import { dayOf } from './when'

export type Aside = { kind: 'quote'; message: Message } | null
export interface Editing {
  id: string
  replies: boolean
}
export class ChatPage {
  readonly id: string
  readonly view: ChatView
  replying = $state<string | null>(null)
  aside = $state.raw<Aside>(null)
  editing = $state.raw<Editing | null>(null)
  flashed = $state<string | null>(null)
  constructor(id: string) {
    this.id = id
    this.view = store().open(id)
  }
  get me(): Who | null {
    return store().me
  }
  get entry(): ChatEntry | null {
    return this.view.entry
  }
  get messages(): readonly Shown[] {
    return this.view.messages
  }
  get before(): boolean {
    return !this.view.atStart
  }
  get after(): boolean {
    return !this.view.atEnd
  }
  readonly members: Member[] = $derived.by(() =>
    this.view.members.map((one) => ({ who: one.who, name: one.name ?? 'Deleted account' })),
  )
  get ready(): boolean {
    return !this.view.loading || this.view.messages.length > 0
  }
  readonly items: Item<Shown>[] = $derived.by(() =>
    rowsOf({
      messages: this.view.messages,
      outbox: this.view.pending,
      me: this.me,
      readAtOpen: this.view.lineAt,
      dayOf,
    }),
  )
  older(): Promise<void> {
    return this.view.atStart ? Promise.resolve() : this.view.older()
  }
  newer(): Promise<void> {
    return this.view.atEnd ? Promise.resolve() : this.view.newer()
  }
  async jump(message: string): Promise<void> {
    if (!this.view.messages.some((one) => one.id === message)) {
      if (!(await this.view.jump(message))) return
    }
    this.flashed = message
  }
  bottom(): Promise<void> {
    return this.view.atEnd ? Promise.resolve() : this.view.latest()
  }
  seen(seq: number): void {
    const entry = this.entry
    if (!entry || seq > entry.readSeq) this.view.read(seq)
  }
  markUnread(message: Message): void {
    this.view.markUnread(message.seq)
  }
  post(text: string, more: Omit<Draft, 'body' | 'quote' | 'via'> = {}): void {
    const body = trimmed(text)
    if (!body && !more.files?.length && !more.poll) return
    const quote = this.aside?.kind === 'quote' && !more.parent ? this.aside.message.id : undefined
    void store()
      .post(this.id, {
        body,
        ...(quote ? { quote } : {}),
        ...(more.parent ? { parent: more.parent } : {}),
        ...(more.alsoToChat ? { alsoToChat: true } : {}),
        ...(more.files?.length ? { files: more.files } : {}),
        ...(more.poll ? { poll: more.poll } : {}),
        ...(more.preview ? { preview: more.preview } : {}),
      })
      .catch(unlessOtherAccount)
    if (!more.parent) this.aside = null
  }
  schedule(text: string, sendAt: number, files: FileRef[] = []): void {
    const body = trimmed(text)
    if (body || files.length) {
      void store()
        .schedule(this.id, { body, ...(files.length ? { files } : {}) }, sendAt)
        .catch(unlessOtherAccount)
    }
  }
  reschedule(held: Post, text: string, sendAt: number | null): void {
    const body = trimmed(text)
    if (!body && !held.files?.length && !held.poll) return
    const draft: Draft = {
      body,
      message: held.message,
      ...(held.parent ? { parent: held.parent } : {}),
      ...(held.quote ? { quote: held.quote } : {}),
      ...(held.files?.length ? { files: held.files } : {}),
      ...(held.poll ? { poll: held.poll } : {}),
      ...(held.preview ? { preview: held.preview } : {}),
      ...(held.alsoToChat ? { alsoToChat: true } : {}),
    }
    void (sendAt === null ? store().post(this.id, draft) : store().schedule(this.id, draft, sendAt)).catch(
      unlessOtherAccount,
    )
  }
  unsend(): Promise<string | null> {
    return store().unsend(this.id)
  }
  edit(message: Message, text: string): void {
    const body = trimmed(text)
    if (body === message.body) return
    if (!body) this.remove(message.id)
    else void store().edit(this.id, message.id, body)
  }
  remove(message: string): void {
    void store().remove(this.id, message)
  }
  react(message: Message, emoji: string): void {
    const me = this.me
    const on = !(me && message.reactions[emoji]?.includes(me))
    if (on) quickReactions.reacted(emoji)
    void store().react(this.id, message.id, emoji, on)
  }
  pin(message: Message): void {
    void store().pin(this.id, message.id, !message.pinned)
  }
  vote(message: Message, answers: number[]): void {
    void store().vote(this.id, message.id, answers)
  }
  closePoll(message: Message): void {
    const mine = this.me ? (message.poll?.votes[this.me] ?? []) : []
    void store().vote(this.id, message.id, mine, true)
  }
  topic(topic: string): void {
    void store().setMeta(this.id, { topic })
  }
  retry(message: string): void {
    void store().retry(this.id, message)
  }
  discard(message: string): void {
    void store().discard(this.id, message)
  }
  save(message: Message): void {
    saved.toggle(this.id, message)
  }
  addAsTask(message: Message): void {
    host().addAsTask?.(this, message, this.entry?.space ?? null)
  }
  async saveAsNote(message: Message): Promise<void> {
    await host().saveAsNote?.(this, message, this.entry?.space ?? null)
  }
  isSaved(message: Message): boolean {
    return saved.has(this.id, message.id)
  }
  search(): void {
    const name = this.entry?.name ?? ''
    chatsView.query = /[\s"]/.test(name) ? `in:"${name.replace(/"/g, '')}" ` : `in:#${name} `
    host().showChats()
  }
  copyLink(message: Message): Promise<void> {
    return copyText(chatLink(this.id, message.id))
  }
  async pinned(): Promise<Message[]> {
    const found = await store().search('has:pin', this.id)
    return found.map((one) => one.message)
  }
  lastOwn(): Message | null {
    const me = this.me
    for (let at = this.messages.length - 1; at >= 0; at--) {
      const one = this.messages[at]
      if (one?.author === me && !one.deleted && !one.poll) return one
    }
    return null
  }
  close(): void {
    this.view.close()
  }
}

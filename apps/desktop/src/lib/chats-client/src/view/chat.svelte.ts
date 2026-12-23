import type { FileRef, Member, Message, Post, Who } from '@orden/chats'
import { chatLink } from '@orden/chats/links'
import type { Box } from '../../../chat-kit/src/api'
import { copyText } from '../../../ui-controls/src/api'
import { host } from './host'
import { chatsView } from './chats-view.svelte'
import { type ChatEntry, type Draft, editKeyOf, type Scheduled, type Shown, unlessOtherAccount } from '../shapes'
import type { View } from '../view.svelte'
import { trimmed } from './compose'
import { type Item, rowsOf } from './rows'
import { quickReactions } from './quick-reactions.svelte'
import { saved } from './saved.svelte'
import { store } from './source.svelte'
import { dayOf } from './when'
import type { Place } from './window'

export type Doing =
  | { readonly t: 'quote'; readonly message: Message }
  | { readonly t: 'edit'; readonly id: string; readonly replies: boolean }
  | { readonly t: 'rewrite'; readonly held: Scheduled }
export class ChatPage {
  readonly id: string
  readonly view: View
  readonly account = store().accountId
  readonly drafts = store().drafts
  private parent = $state<string | null>(null)
  membersOver = $state(false)
  doing = $state.raw<Doing | null>(null)
  flashed = $state<string | null>(null)
  lit = $state<string | null>(null)
  place = $state.raw<Place>('end')
  repliesAtEnd = $state(true)
  picking = $state.raw<{ at: Box; pick: (emoji: string) => void } | null>(null)
  looking = $state.raw<{ files: FileRef[]; start: number } | null>(null)
  polling = $state(false)
  timing = $state.raw<{ at: number; pick: (at: number) => void } | null>(null)
  constructor(
    id: string,
    private readonly narrow: () => boolean = () => false,
  ) {
    this.id = id
    this.view = store().open(id)
  }
  get editing() {
    return this.doing?.t === 'edit' ? this.doing : null
  }
  get covered(): boolean {
    return this.narrow() && (this.replying !== null || this.membersOver)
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
    return this.view.ready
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
    let parent: string | undefined
    if (!this.view.messages.some((one) => one.id === message)) {
      const found = await this.view.jump(message)
      if (!found) return
      if (!found.alsoToChat) parent = found.parent
    }
    this.reply(parent ?? (this.covered ? null : this.replying))
    this.membersOver = false
    this.flashed = message
  }
  get replying(): string | null {
    return this.parent
  }
  reply(parent: string | null): void {
    this.parent = parent
    this.flashed = null
  }
  toEnd(): Promise<void> {
    this.place = 'end'
    this.lit = null
    return this.view.atEnd && !this.view.loading ? Promise.resolve() : this.view.latest()
  }
  seen(seq: number): void {
    const entry = this.entry
    if (!entry || seq > entry.readSeq) this.view.read(seq)
  }
  markUnread(message: Message): void {
    this.view.markUnread(message.seq)
  }
  private do(asked: Promise<unknown>): void {
    void asked.catch(unlessOtherAccount)
  }
  private send(draft: Draft): Promise<string> {
    if (draft.parent) this.repliesAtEnd = true
    if (!draft.parent || draft.alsoToChat) this.do(this.toEnd())
    return store().post(this.id, draft)
  }
  async post(
    text: string,
    more: Omit<Partial<Draft>, 'body' | 'quote' | 'via' | 'account' | 'sent'> = {},
  ): Promise<void> {
    const body = trimmed(text)
    if (!body && !more.files?.length && !more.poll) return
    const quoting = !more.parent && this.doing?.t === 'quote' ? this.doing : null
    const quote = quoting ? { quote: quoting.message.id } : {}
    const draft: Draft = { ...more, body, account: this.account, ...quote }
    const sent = this.send(draft)
    if (quoting) this.doing = null
    await sent.catch((error: unknown) => {
      this.doing ??= quoting
      unlessOtherAccount(error)
    })
  }
  async schedule(text: string, sendAt: number, more: Pick<Draft, 'files' | 'from'> = {}): Promise<void> {
    const body = trimmed(text)
    if (!body && !more.files?.length) return
    const draft: Draft = { ...more, body, account: this.account }
    await store().schedule(this.id, draft, sendAt).catch(unlessOtherAccount)
  }
  async reschedule(held: Post, text: string, sendAt: number | null, from?: string): Promise<void> {
    const body = trimmed(text)
    if (!body && !held.files?.length && !held.poll) return
    const { files: sent, ...rest } = held
    const more = { ...(sent ? { sent } : {}), ...(from ? { from } : {}) }
    const draft: Draft = { ...rest, ...more, body, account: this.account }
    const asked = sendAt === null ? this.send(draft) : store().schedule(this.id, draft, sendAt)
    await asked.catch(unlessOtherAccount)
  }
  async rewrite(held: Scheduled, text: string): Promise<void> {
    const { post } = held
    const body = trimmed(text)
    if (!body && !post.files?.length && !post.poll) return
    const waits = this.view.scheduled.find((one) => one.post.message === post.message)
    if (!waits && (!body || body === post.body)) {
      this.stopRewriting(held)
      return
    }
    const asked = waits
      ? this.reschedule(post, body, waits.sendAt, editKeyOf(this.id, post.message))
      : store().edit(this.id, post.message, body, this.account).catch(unlessOtherAccount)
    this.doing = null
    await asked
  }
  stopRewriting({ post }: Scheduled): void {
    if (this.doing?.t !== 'rewrite' || this.doing.held.post.message !== post.message) return
    this.drafts.keep(editKeyOf(this.id, post.message), post.body, post.body)
    this.doing = null
  }
  unsend(): Promise<string | null> {
    return store().unsend(this.id)
  }
  editedWords(message: Message): string {
    return this.drafts.of(editKeyOf(this.id, message.id), message.body)
  }
  keepEdited(message: Message, words: string): void {
    this.drafts.keep(editKeyOf(this.id, message.id), words, message.body)
  }
  stopEditing(message: Message): void {
    this.keepEdited(message, message.body)
    this.doing = null
  }
  edit(message: Message, text: string): void {
    const body = trimmed(text)
    if (!body || body === message.body) {
      this.stopEditing(message)
      if (!body) this.remove(message.id)
      return
    }
    this.doing = null
    this.do(store().edit(this.id, message.id, body, this.account))
  }
  remove(message: string): void {
    this.do(store().remove(this.id, message, this.account))
  }
  react(message: Message, emoji: string): void {
    const me = this.me
    const on = !(me && message.reactions[emoji]?.includes(me))
    if (on) quickReactions.reacted(emoji)
    this.do(store().react(this.id, message.id, emoji, on, this.account))
  }
  pin(message: Message): void {
    this.do(store().pin(this.id, message.id, !message.pinned, this.account))
  }
  vote(message: Message, answers: number[]): void {
    this.do(store().vote(this.id, message.id, answers, false, this.account))
  }
  closePoll(message: Message): void {
    const mine = this.me ? (message.poll?.votes[this.me] ?? []) : []
    this.do(store().vote(this.id, message.id, mine, true, this.account))
  }
  topic(topic: string): void {
    this.do(store().setMeta(this.id, { topic }, this.account))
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
  async pinned(): Promise<Message[] | null> {
    const found = await store().search('has:pin', this.id)
    return found?.map((one) => one.message) ?? null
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

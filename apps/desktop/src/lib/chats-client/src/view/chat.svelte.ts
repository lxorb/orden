import { dayOf } from '../../../platform/src/api'
import { may, type Member, type Message, type Post, type Who } from '@orden/chats'
import { type Into, type LargePicture, unawaited } from '@orden/contracts'
import type { Face } from '../../../accounts/src/api'
import type { Box } from '../../../chat-kit/src/api'
import { largeOf } from './urls.svelte'
import { host } from './host'
import { chatsView } from './chats-view.svelte'
import { type Act, type ChatEntry, type Draft, editKeyOf, type Scheduled, type Shown } from '../shapes'
import type { View } from '../view.svelte'
import { trimmed } from './compose'
import { sortFiles } from './media'
import { told } from './moderate.svelte'
import { faceOf, nameOf } from './people'
import { type Item, rowsOf } from './rows'
import { quickReactions } from './quick-reactions.svelte'
import { store } from './source.svelte'
import type { Anchor } from '../../../windows/src/api'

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
  place = $state.raw<Anchor | 'end'>('end')
  repliesAtEnd = $state(true)
  picking = $state.raw<{ at: Box; message?: string; pick: (emoji: string) => void } | null>(null)
  looking = $state.raw<{ pictures: LargePicture[]; start: number } | null>(null)
  polling = $state(false)
  timing = $state.raw<{ at: number; pick: (at: number) => void } | null>(null)
  constructor(
    id: string,
    private readonly narrow: () => boolean = () => false,
  ) {
    this.id = id
    this.view = store().open(id)
    this.view.refused = (event, why) => {
      const what = event.kind === 'vote' ? 'poll is over.' : 'message is gone.'
      const reason = why === 'role' ? 'You are not allowed to do that here.' : 'That could not be saved.'
      told.say(id, why === 'gone' ? `This ${what}` : reason, true)
    }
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
  get home(): Into {
    return this.entry?.path ?? { shared: this.entry?.file ?? this.id, vault: false }
  }
  get messages(): readonly Shown[] {
    return this.view.messages
  }
  get space(): string | null {
    return this.entry?.space ?? null
  }
  get canPost(): boolean {
    return may(this.view.role, 'post', this.view.meta.posting)
  }
  readonly members: Member[] = $derived.by(() =>
    this.view.members.map((one) => ({ who: one.who, name: one.name ?? 'Deleted account' })),
  )
  nameOf(who: Who): string {
    return nameOf(who, this.members, this.space)
  }
  faceOf(who: Who): Face {
    return faceOf(who, this.members, this.space)
  }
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
  pickReaction(message: Message, at: Box): void {
    this.picking = { at, message: message.id, pick: (emoji) => this.react(message, emoji) }
  }
  look(message: Message, start: number): void {
    this.looking = { pictures: sortFiles(message.files).seen.map((file) => largeOf(this.id, file)), start }
  }
  private write(act: Act): Promise<boolean> {
    if (act.kind === 'post' && act.sendAt === undefined) {
      if (act.parent) this.repliesAtEnd = true
      if (!act.parent || act.alsoToChat) unawaited(this.toEnd())
    }
    return store().write(this.id, act, this.account)
  }
  async post(
    text: string,
    more: Omit<Partial<Draft>, 'body' | 'quote' | 'via' | 'account' | 'sent'> = {},
  ): Promise<void> {
    const body = trimmed(text)
    if (!body && !more.files?.length && !more.poll) return
    const quoting = !more.parent && this.doing?.t === 'quote' ? this.doing : null
    const quote = quoting ? { quote: quoting.message.id } : {}
    const sent = this.write({ kind: 'post', ...more, body, ...quote })
    if (quoting) this.doing = null
    let went = false
    try {
      went = await sent
    } finally {
      if (!went) this.doing ??= quoting
    }
  }
  resend({ files: sent, ...post }: Post, more: Pick<Partial<Draft>, 'body' | 'from' | 'sendAt'>): Promise<boolean> {
    return this.write({ ...post, ...(sent ? { sent } : {}), ...more })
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
      ? this.resend(post, { body, sendAt: waits.sendAt, from: editKeyOf(this.id, post.message) })
      : this.write({ kind: 'edit', target: post.message, body })
    this.doing = null
    await asked
  }
  stopRewriting({ post }: Scheduled): void {
    if (this.doing?.t !== 'rewrite' || this.doing.held.post.message !== post.message) return
    this.drafts.keep(editKeyOf(this.id, post.message), post.body, post.body)
    this.doing = null
  }
  unsend(parent?: string): void {
    void store().unsend(this.id, parent)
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
    void this.write({ kind: 'edit', target: message.id, body })
  }
  remove(message: string): void {
    void this.write({ kind: 'delete', target: message })
  }
  react(message: Message, emoji: string): void {
    const me = this.me
    const on = !(me && message.reactions[emoji]?.includes(me))
    if (on) quickReactions.reacted(emoji)
    void this.write({ kind: 'react', target: message.id, emoji, on })
  }
  pin(message: Message): void {
    void this.write({ kind: 'pin', target: message.id, on: !message.pinned })
  }
  vote(message: Message, answers: number[], end: { close?: true } = {}): void {
    void this.write({ kind: 'vote', target: message.id, answers, ...end })
  }
  topic(words: string): void {
    const topic = words.trim()
    if (topic !== this.view.meta.topic) void this.write({ kind: 'meta', topic })
  }
  retry(message: string): void {
    void store().retry(this.id, message)
  }
  discard(message: string): void {
    void store().discard(this.id, message)
  }
  search(): void {
    if (!host().showsChats()) return
    const name = this.entry?.name ?? ''
    chatsView.query = /[\s"]/.test(name) ? `in:"${name.replace(/"/g, '')}" ` : `in:#${name} `
    host().showChats()
  }
  async pinned(): Promise<Message[] | null> {
    const found = await store().search('has:pin', this.id)
    return found?.map((one) => one.message) ?? null
  }
  lastOwn(): Message | null {
    return [...this.messages].reverse().find((one) => one.author === this.me && !one.deleted && !one.poll) ?? null
  }
  close(): void {
    this.view.close()
  }
}

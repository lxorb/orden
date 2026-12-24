import type { Message, Notify, Who } from '@orden/chats'
import { decide, type Hush, type Ping } from '@orden/chats/notify'
import type { Notice } from '../../notify/src/api'

export interface Told {
  place: string | null
  members: number
  notify: Notify | null
  mutedUntil: number | null
  readSeq: number
}
export interface Chosen extends Hush {
  previews: boolean
  sound: boolean
}
export interface Words {
  hidden: string
  reply: string
  send: string
}
export interface NoticeWorld {
  me(): Who | null
  account(): string | null
  chat(chat: string): Told | null
  authorOf(chat: string, message: string): Promise<Who | null>
  nameOf(chat: string, who: Who): Promise<string>
  chosen(): Chosen
  active(): boolean
  seen(chat: string): boolean
  now(): number
  show(notice: Notice): void
  unshow(tag: string): void
  open(chat: string, message: string): void
  reply(chat: string, body: string, parent: string | undefined, as: string): Promise<boolean>
  read(chat: string, seq: number): void
}
const LONGEST_LINE = 200
export function lineOf(message: Message): string {
  const first = message.body
    .split('\n')
    .map((line) =>
      line
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/, '')
        .replace(/(\*\*|__|~~|\|\||`)/g, '')
        .trim(),
    )
    .find(Boolean)
  const line = first ?? message.poll?.question ?? message.files[0]?.name ?? ''
  return line.length > LONGEST_LINE ? `${line.slice(0, LONGEST_LINE - 1)}…` : line
}
export class ChatNotices {
  private readonly told = new Map<string, number>()
  private readonly showing = new Map<string, number>()
  private readonly turns = new Map<string, Promise<void>>()
  private readonly rung = new Set<string>()
  constructor(
    private readonly world: NoticeWorld,
    private readonly words: () => Words,
  ) {}
  arrived(chat: string, messages: readonly Message[]): void {
    const as = this.world.account()
    this.turn(chat, () => this.tell(chat, as, messages))
  }
  read(chat: string, seq: number): void {
    this.keep(chat, seq)
    const shown = this.showing.get(chat)
    if (shown !== undefined && shown <= seq) {
      this.showing.delete(chat)
      this.world.unshow(chat)
    }
  }
  ring(notice: Notice & { tag: string }): void {
    this.rung.add(notice.tag)
    this.world.show(notice)
  }
  forget(): void {
    for (const tag of [...this.showing.keys(), ...this.rung]) this.world.unshow(tag)
    this.showing.clear()
    this.rung.clear()
  }
  private keep(chat: string, seq: number): void {
    this.told.set(chat, Math.max(this.told.get(chat) ?? 0, seq))
  }
  private turn(chat: string, work: () => Promise<void>): void {
    const next = (this.turns.get(chat) ?? Promise.resolve()).then(work).catch(() => {
      // A message whose people could not be asked about is not told: the chat's count
      // still moves, and the next message is decided as ever.
    })
    this.turns.set(chat, next)
    void next.then(() => {
      if (this.turns.get(chat) === next) this.turns.delete(chat)
    })
  }
  private async tell(id: string, as: string | null, messages: readonly Message[]): Promise<void> {
    const decided = this.told.get(id) ?? 0
    const fresh = messages.filter((one) => one.seq > decided && !one.deleted).sort((a, b) => b.seq - a.seq)
    const newest = fresh[0]
    if (!newest) return
    this.keep(id, newest.seq)
    for (const message of fresh) {
      const repliesTo = message.parent ? await this.world.authorOf(id, message.parent) : null
      const name = await this.world.nameOf(id, message.author)
      if (this.decided(id, as, message, repliesTo, name) !== 'level') return
    }
  }
  private decided(id: string, as: string | null, message: Message, repliesTo: Who | null, name: string): Ping | null {
    const chat = this.world.chat(id)
    const me = this.world.me()
    if (!chat || !me || this.world.account() !== as || message.seq <= chat.readSeq) return null
    const chosen = this.world.chosen()
    const now = this.world.now()
    const local = new Date(now)
    const ping = decide({
      me,
      message: { author: message.author, body: message.body, mentions: message.mentions, repliesTo },
      chat,
      hush: chosen,
      moment: { now, day: local.getDay(), minute: local.getHours() * 60 + local.getMinutes() },
      active: this.world.active(),
      seen: this.world.seen(id),
    })
    if (ping === 'show') this.show(id, as, chat, message, chosen, name)
    return ping
  }
  private show(id: string, as: string | null, chat: Told, message: Message, chosen: Chosen, name: string): void {
    const words = this.words()
    this.showing.set(id, message.seq)
    this.world.show({
      title: chosen.previews ? name : words.hidden,
      body: chosen.previews ? lineOf(message) : '',
      tag: id,
      from: chosen.previews ? (chat.place ?? '') : '',
      silent: !chosen.sound,
      opened: () => this.world.open(id, message.id),
      reply: {
        placeholder: words.reply,
        send: words.send,
        replied: (text) => void this.answered(id, message, text, as),
      },
    })
  }
  async answered(
    id: string,
    message: Message,
    text: string,
    as: string | null = this.world.account(),
  ): Promise<boolean> {
    if (!as || !(await this.world.reply(id, text.trim(), message.parent, as))) return false
    this.world.read(id, message.seq)
    this.read(id, message.seq)
    return true
  }
}

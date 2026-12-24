import type { Who } from '@orden/chats'
import type { ChatRow } from '@orden/chats/wire'
import { oneAtATime } from '../../platform/src/api'
import { type ChatCache, isMain } from './cache'
import { untilRead } from './until-read'

const HIDDEN_COUNTED = 500
interface Count {
  after: number
  unread: number
}
interface Counted {
  row(chat: string): ChatRow | null
  me(): Who | null
  hidden(): ReadonlySet<Who>
  draw(): void
}
export class Counts {
  private readonly counts = new Map<string, Count>()
  private readonly counting = new Map<string, () => Promise<void>>()
  constructor(
    private readonly cache: ChatCache,
    private readonly of: Counted,
  ) {}
  unread(row: ChatRow): number {
    const held = this.counts.get(row.id)
    if (held?.after !== row.readSeq) this.again(row.id)
    return row.readSeq >= row.lastSeq ? 0 : (held?.unread ?? 0)
  }
  clear(): void {
    this.counts.clear()
  }
  again(chat: string): void {
    const count = this.counting.get(chat) ?? oneAtATime(() => this.count(chat))
    this.counting.set(chat, count)
    void count()
  }
  private async count(chat: string): Promise<void> {
    const counted = await untilRead(
      () => this.counted(chat),
      () => this.of.row(chat) !== null,
    )
    if (!counted) return
    this.counts.set(chat, counted)
    this.of.draw()
  }
  private async counted(chat: string): Promise<Count | null> {
    const me = this.of.me()
    const after = this.of.row(chat)?.readSeq
    if (!me || after === undefined) return null
    const all = await this.cache.unread(chat, after, me)
    const unread = all && this.of.hidden().size ? Math.max(0, all - (await this.hiddenAfter(chat, after, me))) : all
    return { after, unread }
  }
  private async hiddenAfter(chat: string, after: number, me: Who): Promise<number> {
    const hidden = this.of.hidden()
    const rows = await this.cache.window({ chat, after, limit: HIDDEN_COUNTED })
    return rows.filter(
      ({ message }) => isMain(message) && !message.deleted && message.author !== me && hidden.has(message.author),
    ).length
  }
}

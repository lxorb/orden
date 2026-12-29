import type { Who } from '@orden/chats'
import type { ChatRow } from '@orden/chats/wire'
import { oneAtATime } from '../../platform/src/api'
import type { ChatCache } from './cache'
import { untilRead } from './until-read'

interface Count {
  after: number
  unread: number
}
interface Counted {
  row(chat: string): ChatRow | null
  me(): Who | null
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
    return { after, unread: await this.cache.unread(chat, after, me) }
  }
}

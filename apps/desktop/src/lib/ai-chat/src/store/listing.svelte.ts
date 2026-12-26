import {
  FIRST_STATE,
  type Move,
  movedTo,
  next as nextState,
  statesOf,
  type Thread,
} from '../../../ai-providers/src/api'
import { headOf, wordsOf } from '../chat/thread-file'
import { chatsOf, isDeleted, isNew, type Listed, listEveryThread, unreadOf } from '../chat/threads'
import { tasks } from '../commands/tasks.svelte'
import type { Answers } from './answers.svelte'
import type { Sends } from './sends.svelte'

export class Listing {
  private known = $state.raw<readonly Listed[]>([])
  readonly every = $derived(this.merged(this.known))
  readonly heads = $derived(chatsOf(this.every))
  readonly unread = $derived(unreadOf(this.every))
  readonly states = $derived(statesOf(this.every))
  spaces: readonly string[] = []
  private spared = 0
  private readonly words = new WeakMap<Thread, { at: string; words: string }>()
  constructor(
    private readonly live: Map<string, Thread>,
    private readonly lives: Answers,
    private readonly sends: Sends,
  ) {}
  spaceOf(id: string): string | null {
    return (this.live.get(id) ?? this.every.find((one) => one.id === id))?.space ?? null
  }
  async read(): Promise<boolean> {
    const { spaces } = this
    const read = await this.onDisk(spaces)
    if (this.spaces !== spaces) return false
    this.known = read
    return true
  }
  again(): void {
    this.known = this.merged(this.known)
  }
  moved(moves: readonly Move[]): void {
    this.known = this.every.map((one) => ({ ...one, provider: movedTo(one.provider, moves) }))
  }
  spare(id: string): void {
    this.again()
    this.live.delete(id)
    this.spared++
  }
  settled<T extends Pick<Listed, 'id' | 'state' | 'elsewhere'>>(head: T): T {
    const { id, elsewhere, state = FIRST_STATE } = head
    if (this.lives.busy(id) || elsewhere || tasks.of(id).length) return head
    const now = nextState(state, { type: 'relaunch' })
    return now === state ? head : { ...head, state: now }
  }
  private async onDisk(spaces: readonly string[]): Promise<readonly Listed[]> {
    const { spared } = this
    const read = await listEveryThread(spaces).catch(() => this.every)
    return spared === this.spared ? read : this.onDisk(spaces)
  }
  private wordsIn(thread: Thread): string {
    const at = `${thread.updated}:${thread.turns.length}:${thread.turns.at(-1)?.parts.length ?? 0}`
    const known = this.words.get(thread)
    if (known?.at === at) return known.words
    const words = wordsOf(thread)
    this.words.set(thread, { at, words })
    return words
  }
  private merged(read: readonly Listed[]): Listed[] {
    const isShown = (thread: Thread) =>
      !isDeleted(thread.id) &&
      this.spaces.includes(thread.space) &&
      (!isNew(thread) || this.lives.running.includes(thread.id) || !!this.sends.queued[thread.id])
    const mine = [...this.live.values()].filter(isShown).map((thread) => ({
      ...headOf(thread, this.wordsIn(thread)),
      space: thread.space,
      ...(thread.elsewhere ? { elsewhere: true } : {}),
    }))
    const theirs = read.filter(({ id }) => !isDeleted(id) && !this.live.has(id))
    return Object.values(Object.fromEntries([...theirs, ...mine].map((one) => [one.id, one])))
      .sort((a, b) => b.updated - a.updated)
      .map((one) => this.settled(one))
  }
}

import type { Part, Thread } from '../../../ai-providers/src/api'
import { writing } from '../../../parting/src/api'
import { afterQuiet } from '../../../platform/src/api'

export const KEEP_QUIET = 1_000
export const KEEP_AT_MOST = 3_000
export const ANSWER_BEAT = 30_000

export class AnswerWrites {
  private readonly grown = new Set<Thread>()
  private readonly soon = afterQuiet(() => this.all(), KEEP_QUIET, KEEP_AT_MOST)
  private beat: ReturnType<typeof setInterval> | null = null
  constructor(
    private readonly keep: (thread: Thread) => Promise<void>,
    private readonly answering: () => readonly Thread[],
  ) {}
  has(thread: Thread): boolean {
    return this.grown.has(thread)
  }
  over(thread: Thread): void {
    this.grown.delete(thread)
  }
  now(thread: Thread): void {
    this.beat ??= setInterval(() => this.alive(), ANSWER_BEAT)
    this.grown.delete(thread)
    void this.keep(thread)
  }
  grew(thread: Thread, part: Part): void {
    if (part.kind === 'tool' && part.state !== 'running' && part.state !== 'asking') {
      this.now(thread)
      return
    }
    this.grown.add(thread)
    this.soon()
  }
  private all(): void {
    this.soon.cancel()
    for (const thread of this.grown) writing(this.keep(thread))
    this.grown.clear()
  }
  private alive(): void {
    const answering = this.answering()
    for (const thread of answering) void this.keep(thread)
    if (answering.length || this.beat === null) return
    clearInterval(this.beat)
    this.beat = null
  }
}

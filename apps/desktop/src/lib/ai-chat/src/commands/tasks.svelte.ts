export type TaskKind = 'goal' | 'loop' | 'subtask' | 'batch' | 'research' | 'fork'
const ANSWERS: ReadonlySet<TaskKind> = new Set(['subtask', 'batch', 'research'])
interface Task {
  id: string
  thread: string
  kind: TaskKind
  label: string
  started: number
  helper?: string
  stop(): void
}
class Tasks {
  list = $state.raw<Task[]>([])
  private told: ((thread: string) => void) | null = null
  watch(tell: (thread: string) => void): () => void {
    this.told = tell
    return () => {
      if (this.told === tell) this.told = null
    }
  }
  add(task: Omit<Task, 'id' | 'started'>): Task {
    const made: Task = { ...task, id: crypto.randomUUID(), started: Date.now() }
    this.list = [...this.list, made]
    this.told?.(made.thread)
    return made
  }
  async during<T>(task: Omit<Task, 'id' | 'started' | 'stop'>, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const stopper = new AbortController()
    const { id } = this.add({ ...task, stop: () => stopper.abort() })
    try {
      return await work(stopper.signal)
    } finally {
      this.done(id)
    }
  }
  done(id: string): void {
    const ending = this.list.find((one) => one.id === id)
    this.list = this.list.filter((one) => one.id !== id)
    if (ending) this.told?.(ending.thread)
  }
  of(thread: string): Task[] {
    return this.list.filter((one) => one.thread === thread)
  }
  answering(thread: string): boolean {
    return this.list.some((one) => one.thread === thread && ANSWERS.has(one.kind))
  }
  stop(thread: string, kind?: TaskKind): number {
    const ending = this.of(thread).filter((one) => !kind || one.kind === kind)
    for (const one of ending) {
      this.done(one.id)
      one.stop()
    }
    return ending.length
  }
}
export const tasks = new Tasks()

export class Asking<Answer> {
  private worker: Worker | null = null
  private dead = false
  private asked = 0
  private readonly waiting = new Map<number, (answer: Answer | null) => void>()
  constructor(private readonly start: () => Worker) {}
  tell(message: object, moved: Transferable[] = []): boolean {
    if (this.dead) return false
    try {
      this.worker ??= this.started()
      this.worker.postMessage(message, moved)
      return true
    } catch {
      return false
    }
  }
  ask(message: object, moved: Transferable[] = [], signal?: AbortSignal): Promise<Answer | null> {
    const id = ++this.asked
    return new Promise((done) => {
      this.waiting.set(id, done)
      if (!this.tell({ ...message, id }, moved)) this.answer(id, null)
      const drop = () => {
        if (this.waiting.has(id)) this.tell({ kind: 'drop', id })
        this.answer(id, null)
      }
      signal?.addEventListener('abort', drop, { once: true })
    })
  }
  end(): void {
    this.worker?.terminate()
    this.worker = null
    for (const id of [...this.waiting.keys()]) this.answer(id, null)
  }
  private answer(id: number, answer: Answer | null): void {
    const done = this.waiting.get(id)
    this.waiting.delete(id)
    if (done) done(answer)
    else (answer as Partial<ImageBitmap> | null)?.close?.()
  }
  private started(): Worker {
    const worker = this.start()
    worker.onmessage = ({ data }: MessageEvent<{ id: number; answer: Answer | null }>) =>
      this.answer(data.id, data.answer)
    worker.onerror = worker.onmessageerror = () => {
      this.dead = true
      this.end()
    }
    return worker
  }
}

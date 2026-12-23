interface Answer {
  readonly id: number
  readonly image: ImageBitmap | Blob | null
}
export class Asking<Said extends Answer> {
  private worker: Worker | null = null
  private broken = false
  private asked = 0
  private readonly waiting = new Map<number, (image: Said['image']) => void>()
  constructor(private readonly start: () => Worker) {}
  tell(message: object, moved: Transferable[] = []): void {
    if (!this.broken) (this.worker ??= this.started()).postMessage(message, moved)
  }
  ask(message: object, moved: Transferable[] = [], signal?: AbortSignal): Promise<Said['image']> {
    const id = ++this.asked
    return new Promise((done) => {
      this.waiting.set(id, done)
      this.tell({ ...message, id }, moved)
      if (this.broken) this.answer(id, null)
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
  private answer(id: number, image: Said['image']): void {
    const done = this.waiting.get(id)
    this.waiting.delete(id)
    if (done) done(image)
    else if (image && 'close' in image) image.close()
  }
  private started(): Worker {
    const worker = this.start()
    worker.onmessage = ({ data }: MessageEvent<Said>) => this.answer(data.id, data.image)
    worker.onerror = () => {
      this.broken = true
      this.end()
    }
    return worker
  }
}

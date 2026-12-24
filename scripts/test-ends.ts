import { relative } from 'node:path'
import { ForksPoolWorker, type PoolOptions, type PoolRunnerInitializer, type WorkerRequest } from 'vitest/node'

class EndingWorker extends ForksPoolWorker {
  override readonly name = 'ending-forks'
  private readonly failed = new Set<(error: Error) => void>()
  private limit: NodeJS.Timeout | undefined
  private readonly minutes: number
  constructor(options: PoolOptions, minutes: number) {
    super(options)
    this.minutes = minutes
  }
  override on(event: string, heard: (...args: unknown[]) => void) {
    if (event === 'error') this.failed.add(heard)
    super.on(event, heard)
  }
  override off(event: string, heard: (...args: unknown[]) => void) {
    if (event === 'error') this.failed.delete(heard)
    super.off(event, heard)
  }
  override send(message: WorkerRequest) {
    if (message.type === 'run' || message.type === 'collect') {
      const files = message.context.files.map((one) => relative(process.cwd(), one.filepath)).join(', ')
      const late = new Error(
        `${files} did not end within ${String(this.minutes)} minutes: its imports wait for each other, a mock waits for the module it replaces, or a loop has no end`,
      )
      clearTimeout(this.limit)
      this.limit = setTimeout(() => {
        for (const heard of [...this.failed]) heard(late)
      }, this.minutes * 60_000)
    }
    super.send(message)
  }
  override stop() {
    clearTimeout(this.limit)
    return super.stop()
  }
}

export const endsWithin = (minutes: number): PoolRunnerInitializer => ({
  name: 'ending-forks',
  createPoolWorker: (options) => new EndingWorker(options, minutes),
})
export const pool = endsWithin(5)

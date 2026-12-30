import { unturned } from '../../platform/src/api'
import { DROPPED } from './reloading.svelte'
import { Standing } from './standing.svelte'

const TROUBLE_SHOWN = 5000
class Busy {
  private depth = $state(0)
  label = $state<string | null>(null)
  told = $state<string | null>(null)
  readonly troubles = new Standing<string>({ ms: TROUBLE_SHOWN })
  private readonly underway = new Set<string>()
  get trouble(): string | null {
    return this.troubles.now
  }
  get active(): boolean {
    return this.depth > 0
  }
  async run<T>(label: string, work: () => Promise<T>): Promise<T> {
    if (this.depth === 0) this.troubles.pass()
    this.depth += 1
    this.label = unturned(label)
    try {
      return await work()
    } finally {
      this.depth -= 1
      if (this.depth === 0) this.label = this.told = null
    }
  }
  async tried<T>(work: () => Promise<T | null | undefined>, refused: string): Promise<T | null> {
    const done = await this.run('Saving', work).catch(() => null)
    if (done) return done
    this.failed(refused)
    return null
  }
  tell(said: string | null) {
    this.told = said
  }
  failed(reason: string, shown?: number) {
    if (reason) this.troubles.say(unturned(reason), shown)
  }
  start(label: string, work: () => Promise<unknown>, once?: string) {
    void this.doing(label, work, once)
  }
  doing(label: string, work: () => Promise<unknown>, once?: string): Promise<Error | null> {
    if (once !== undefined) {
      if (this.underway.has(once)) return Promise.resolve(new Error(`${label}: the same is already under way`))
      this.underway.add(once)
    }
    return this.run(label, work)
      .then(() => null)
      .catch((error: unknown) => {
        if (error !== DROPPED) {
          console.error(error)
          this.failed(`${label}: ${error instanceof Error ? error.message : String(error)}`)
        }
        return error instanceof Error ? error : new Error(String(error))
      })
      .finally(() => {
        if (once !== undefined) this.underway.delete(once)
      })
  }
}
export const busy = new Busy()

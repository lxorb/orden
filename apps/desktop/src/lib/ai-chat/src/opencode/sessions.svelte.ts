import { isString, keepJson, Kept, recordOf, stored } from '../../../platform/src/api'

const SINCE = 'orden:opencode-since'
class OpenCodeSessions {
  private readonly held = new Kept('orden:opencode-sessions', (saved) => recordOf(saved, isString))
  of(thread: string): string | undefined {
    return this.held.value[thread]
  }
  set(thread: string, session: string): void {
    this.held.change((held) => ({ ...held, [thread]: session }))
  }
  since(): number {
    const value = stored(SINCE)
    if (typeof value === 'number') return value
    const now = Date.now()
    keepJson(SINCE, now)
    return now
  }
  earlier(head: { id: string; updated: number }): boolean {
    return !this.of(head.id) && head.updated < this.since()
  }
}
export const openCodeSessions = new OpenCodeSessions()

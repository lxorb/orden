import { isString, amend, Kept, recordOf, stored } from '../../../platform/src/api'

const SINCE = 'orden:opencode-since'
const TOLD = ':told'
const without = (held: Record<string, string>, thread: string) =>
  Object.fromEntries(Object.entries(held).filter(([key]) => key !== thread && key !== thread + TOLD))
class OpenCodeSessions {
  private readonly held = new Kept('orden:opencode-sessions', (saved) => {
    const all = recordOf(saved, isString)
    return Object.fromEntries(
      Object.entries(all).filter(([key]) => !key.endsWith(TOLD) || key.slice(0, -TOLD.length) in all),
    )
  })
  of(thread: string): string | undefined {
    return this.held.value[thread]
  }
  told(thread: string): string | undefined {
    return this.held.value[thread + TOLD]
  }
  set(thread: string, session: string, told?: string): void {
    this.held.change((held) => ({
      ...without(held, thread),
      [thread]: session,
      ...(told === undefined ? {} : { [thread + TOLD]: told }),
    }))
  }
  forget(thread: string): void {
    this.held.change((held) => without(held, thread))
  }
  since(): number {
    const value = stored(SINCE)
    if (typeof value === 'number') return value
    const now = Date.now()
    amend(SINCE, () => now)
    return now
  }
  earlier(head: { id: string; updated: number }): boolean {
    return !this.of(head.id) && head.updated < this.since()
  }
}
export const openCodeSessions = new OpenCodeSessions()

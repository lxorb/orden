import { account } from '../../../accounts/src/api'
import { forget, isNumber, Kept, recordOf } from '../../../platform/src/api'

const KEY = 'orden:chat-reactions'
const KEPT = 24
const FADE = 0.9
export const FIRST_REACTIONS = ['👍', '❤️', '😂']
class QuickReactions {
  private readonly used = new Kept(KEY, (saved) => recordOf(saved, isNumber))
  first(count: number): string[] {
    const learned = Object.entries(this.used.value)
      .sort((a, b) => b[1] - a[1])
      .map(([emoji]) => emoji)
    return [...new Set([...learned, ...FIRST_REACTIONS])].slice(0, count)
  }
  reacted(emoji: string): void {
    this.used.change((used) => {
      const next = Object.fromEntries(Object.entries(used).map(([one, score]) => [one, score * FADE]))
      next[emoji] = (next[emoji] ?? 0) + 1
      return Object.fromEntries(
        Object.entries(next)
          .sort((a, b) => b[1] - a[1])
          .slice(0, KEPT),
      )
    })
  }
  forget(): void {
    forget(KEY)
    this.used.reread()
  }
}
export const quickReactions = new QuickReactions()
account.forgetWithSession(() => quickReactions.forget())

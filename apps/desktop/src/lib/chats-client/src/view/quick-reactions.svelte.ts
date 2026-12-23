import { isNumber, recordOf } from '../../../platform/src/api'
import { KeptByAccount } from '../kept-by-account'

const KEPT = 24
const FADE = 0.9
const FIRST_REACTIONS = ['👍', '❤️', '😂', '🎉', '🙏']
class QuickReactions {
  private readonly used = new KeptByAccount('orden:chat-reactions', (saved) => recordOf(saved, isNumber), {})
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
}
export const quickReactions = new QuickReactions()

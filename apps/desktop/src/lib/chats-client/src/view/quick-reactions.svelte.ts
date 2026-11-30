import { account } from '../../../accounts/src/api'
import { forget, isNumber, isRecord, keepJson, stored } from '../../../platform/src/api'

const KEY = 'orden:chat-reactions'
const KEPT = 24
const FADE = 0.9
export const FIRST_REACTIONS = ['👍', '❤️', '😂']
function read(): Record<string, number> {
  const said = stored(KEY)
  if (!isRecord(said)) return {}
  return Object.fromEntries(Object.entries(said).filter((one): one is [string, number] => isNumber(one[1])))
}
class QuickReactions {
  used = $state<Record<string, number>>(read())
  first(count: number): string[] {
    const learned = Object.entries(this.used)
      .sort((a, b) => b[1] - a[1])
      .map(([emoji]) => emoji)
    return [...new Set([...learned, ...FIRST_REACTIONS])].slice(0, count)
  }
  reacted(emoji: string): void {
    const faded = Object.entries(this.used).map(([one, score]): [string, number] => [one, score * FADE])
    const next = Object.fromEntries(faded)
    next[emoji] = (next[emoji] ?? 0) + 1
    this.used = Object.fromEntries(
      Object.entries(next)
        .sort((a, b) => b[1] - a[1])
        .slice(0, KEPT),
    )
    keepJson(KEY, this.used)
  }
  forget(): void {
    this.used = {}
    forget(KEY)
  }
}
export const quickReactions = new QuickReactions()
account.forgetWithSession(() => quickReactions.forget())

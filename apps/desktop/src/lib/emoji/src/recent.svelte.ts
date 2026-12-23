import { isNumber, Kept, stringList } from '../../platform/src/api'
import type { Tone } from './tones'

const RECENT_KEY = 'orden:emoji-recent'
const MOST_RECENT = 16
const STARTERS = ['👍', '❤️', '😂']
const toneIn = (said: unknown): Tone =>
  isNumber(said) && Number.isInteger(said) && said >= 0 && said <= 5 ? (said as Tone) : 0
class EmojiRecent {
  private readonly kept = new Kept(RECENT_KEY, (saved) => stringList(saved)?.slice(0, MOST_RECENT) ?? [])
  get list(): string[] {
    return this.kept.value
  }
  private readonly worn = new Kept('orden:emoji-tone', toneIn)
  get tone(): Tone {
    return this.worn.value
  }
  first(count: number): string[] {
    return [...new Set([...this.list, ...STARTERS])].slice(0, count)
  }
  add(emoji: string): void {
    this.kept.change((list) => [emoji, ...list.filter((one) => one !== emoji)].slice(0, MOST_RECENT))
  }
  setTone(tone: Tone): void {
    this.worn.change(() => tone)
  }
}
export const emojiRecent = new EmojiRecent()

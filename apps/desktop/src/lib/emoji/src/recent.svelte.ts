import { isNumber, keepJson, Kept, stored, stringList } from '../../platform/src/api'
import type { Tone } from './tones'

const RECENT_KEY = 'orden:emoji-recent'
const TONE_KEY = 'orden:emoji-tone'
const MOST_RECENT = 16
const STARTERS = ['👍', '❤️', '😂']
function storedTone(): Tone {
  const said = stored(TONE_KEY)
  return isNumber(said) && Number.isInteger(said) && said >= 0 && said <= 5 ? (said as Tone) : 0
}
class EmojiRecent {
  private readonly kept = new Kept(RECENT_KEY, (saved) => stringList(saved)?.slice(0, MOST_RECENT) ?? [])
  get list(): string[] {
    return this.kept.value
  }
  tone = $state<Tone>(storedTone())
  first(count: number): string[] {
    return [...new Set([...this.list, ...STARTERS])].slice(0, count)
  }
  add(emoji: string): void {
    this.kept.change((list) => [emoji, ...list.filter((one) => one !== emoji)].slice(0, MOST_RECENT))
  }
  setTone(tone: Tone): void {
    this.tone = tone
    keepJson(TONE_KEY, tone)
  }
}
export const emojiRecent = new EmojiRecent()

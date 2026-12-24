import { Standing } from '../../ui-kit/src/api'

class Trouble extends Standing<string> {
  last = $state<string | null>(null)
  override say(words: string) {
    this.last = words
    super.say(words)
  }
  forget() {
    this.last = null
    this.only()
  }
}
export const syncTrouble = new Trouble({ on: 'undo-toast' })

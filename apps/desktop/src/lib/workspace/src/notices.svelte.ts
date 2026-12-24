import { fileThere, log } from '../../platform/src/api'
import { notice, Standing } from '../../ui-kit/src/api'

export const unread = {
  say(path: string) {
    log('warn', `open: ${path} would not read`)
    notice.say('That file could not be read')
  },
  async there(path: string): Promise<boolean> {
    if (!(await fileThere(path))) return false
    this.say(path)
    return true
  },
}
interface Unmet {
  readonly words: 'Not moved' | 'Not done' | 'Not undone'
  readonly retry: () => void
  readonly skip?: () => void
  readonly stands?: () => boolean
}
class Failed extends Standing<Unmet> {
  tell(words: Unmet['words'], retry: () => void, step: Pick<Unmet, 'skip' | 'stands'> = {}) {
    this.say({ words, retry, ...step })
  }
  again() {
    const now = this.now
    this.dismiss()
    now?.retry()
  }
  giveUp() {
    const now = this.now
    this.dismiss()
    now?.skip?.()
  }
}
export const failed = new Failed({ on: 'undo-toast', stands: ({ stands }) => stands?.() !== false })

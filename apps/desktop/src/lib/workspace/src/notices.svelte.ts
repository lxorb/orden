import { fileThere, log } from '../../platform/src/api'
import { askSheet } from '@orden/contracts'
import { UNDO_LINGER, undoToast } from '../../undo-toast/src/api'

class Lingering {
  private timer: ReturnType<typeof setTimeout> | undefined
  protected told() {
    void askSheet('undo-toast')
    this.linger()
  }
  hold() {
    clearTimeout(this.timer)
  }
  linger() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.dismiss(), UNDO_LINGER)
  }
  dismiss() {
    clearTimeout(this.timer)
  }
}
class GateNote extends Lingering {
  said = $state<string | null>(null)
  show(words: string) {
    this.said = words
    this.told()
  }
  override dismiss() {
    this.said = null
    super.dismiss()
  }
}
class Unread extends Lingering {
  shown = $state(false)
  say(path: string) {
    log('warn', `open: ${path} is there and would not read`)
    this.shown = true
    this.told()
  }
  async there(path: string): Promise<boolean> {
    if (!(await fileThere(path))) return false
    this.say(path)
    return true
  }
  override dismiss() {
    this.shown = false
    super.dismiss()
  }
}
interface Unmet {
  readonly words: 'Not moved' | 'Not done' | 'Not undone'
  readonly retry: () => void
  readonly skip?: () => void
  readonly stands?: () => boolean
}
class Failed extends Lingering {
  private unmet = $state.raw<Unmet | null>(null)
  get now(): Unmet | null {
    return this.unmet?.stands?.() === false ? null : this.unmet
  }
  tell(words: Unmet['words'], retry: () => void, step: Pick<Unmet, 'skip' | 'stands'> = {}) {
    undoToast.dismiss()
    this.unmet = { words, retry, ...step }
    this.told()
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
  override dismiss() {
    this.unmet = null
    super.dismiss()
  }
}
export const gateNote = new GateNote()
export const unread = new Unread()
export const failed = new Failed()

import { askSheet } from '@orden/contracts'
import { UNDO_LINGER } from '../../undo-toast/src/api'

class Trouble {
  said = $state<string | null>(null)
  last = $state<string | null>(null)
  private timer: ReturnType<typeof setTimeout> | undefined
  show(words: string) {
    this.said = words
    this.last = words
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
    this.said = null
    clearTimeout(this.timer)
  }
  forget() {
    this.dismiss()
    this.last = null
  }
}
export const syncTrouble = new Trouble()
export function troubleToast(words: string): void {
  syncTrouble.show(words)
  void askSheet('undo-toast')
}

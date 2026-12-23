import { askSheet, unawaited } from '@orden/contracts'
import type { Target } from './context'

class PdfAsk {
  open = $state(false)
  target: Target | null = null
  private answered: ((go: boolean) => void) | null = null
  ask(target: Target): Promise<boolean> {
    this.answered?.(false)
    this.target = target
    this.open = true
    unawaited(askSheet('export'))
    return new Promise((resolve) => (this.answered = resolve))
  }
  answer(go: boolean) {
    this.open = false
    this.target = null
    this.answered?.(go)
    this.answered = null
  }
}
export const pdfAsk = new PdfAsk()

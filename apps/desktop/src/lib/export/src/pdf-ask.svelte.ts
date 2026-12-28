import { askSheet, type Source, sourceOf, unawaited } from '@orden/contracts'
import type { Target } from './context'

class PdfAsk {
  open = $state(false)
  target: Target | null = null
  source = $state.raw<Source>('names')
  private answered: ((go: boolean) => void) | null = null
  ask(target: Target): Promise<boolean> {
    this.answered?.(false)
    this.target = target
    this.source = sourceOf(target.path)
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

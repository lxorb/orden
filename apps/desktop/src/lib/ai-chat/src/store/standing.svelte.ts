import { KeptText } from '../../../platform/src/api'

class Standing {
  private readonly kept = new KeptText(
    'orden:ai-standing-instructions',
    (text) => text ?? '',
    (text) => text || null,
  )
  get text(): string {
    return this.kept.value
  }
  set(text: string): void {
    this.kept.change(() => (text.trim() ? text : ''))
  }
}
export const instructionsKept = new Standing()
export function standingInstructions(text = instructionsKept.text): string {
  return text.trim() ? `The reader's standing instructions:\n${text.trim()}` : ''
}

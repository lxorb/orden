import type { Turn } from '../../../ai-providers/src/api'
import { shortcuts } from '../../../shortcuts/src/api'
import { askingIn } from '../chat-parts'

export const latestAsked = (turns: readonly Turn[]): string | null =>
  askingIn(turns)
    .flatMap(({ result }) => (result?.approval && !result.questions ? [result.approval] : []))
    .at(-1) ?? null
export function answerByKeys(
  event: KeyboardEvent,
  turns: readonly Turn[],
  answer: (approval: string, allow: boolean) => unknown,
): boolean {
  const allow = shortcuts.pressed('ai.approve', event) ? true : shortcuts.pressed('ai.deny', event) ? false : null
  if (allow === null) return false
  if (!event.repeat) {
    const approval = latestAsked(turns)
    if (approval === null) return false
    void answer(approval, allow)
  }
  event.preventDefault()
  event.stopPropagation()
  return true
}

import { shortcuts } from '../../../shortcuts/src/api'
import { asksOf } from '../chat-parts'

export const latestAsked = (thread: string | undefined): string | null =>
  asksOf(thread)
    .filter((one) => !one.questions)
    .at(-1)?.id ?? null
export function answerByKeys(
  event: KeyboardEvent,
  thread: string | undefined,
  answer: (approval: string, allow: boolean) => unknown,
): boolean {
  const allow = shortcuts.pressed('ai.approve', event) ? true : shortcuts.pressed('ai.deny', event) ? false : null
  if (allow === null) return false
  if (!event.repeat) {
    const approval = latestAsked(thread)
    if (approval === null) return false
    void answer(approval, allow)
  }
  event.preventDefault()
  event.stopPropagation()
  return true
}

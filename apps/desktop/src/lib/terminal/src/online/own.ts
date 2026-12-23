import type { Term } from '@orden/online'
import { termOf, termText } from '@orden/online/term'

export const sessionIn = (words: string | null): string | undefined => termOf(words ?? '')?.session
export function wordsFor(now: string, term: Term): string | null {
  const said = termOf(now)
  if (said?.session === term.session) return null
  return termText({
    ...term,
    ...(said?.icon ? { icon: said.icon } : {}),
    ...(said?.iconColor ? { iconColor: said.iconColor } : {}),
  })
}

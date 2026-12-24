import { whenQuiet } from '../../platform/src/api'
import { together } from './hear'

export interface ScrollEnd {
  top(): number
  show(position: number): void
  onScroll(run: () => void): () => void
}
const ECHO = 150
export function linkScroll(a: ScrollEnd, b: ScrollEnd): () => void {
  let leading: ScrollEnd | null = null
  const quiet = whenQuiet(() => (leading = null), ECHO)
  const carry = (from: ScrollEnd, to: ScrollEnd) => () => {
    if (leading && leading !== from) return
    leading = from
    quiet()
    to.show(from.top())
  }
  return together(() => quiet.cancel(), a.onScroll(carry(a, b)), b.onScroll(carry(b, a)))
}

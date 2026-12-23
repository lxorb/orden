import type { EditorState } from '@codemirror/state'
import { VERBATIM_BLOCKS } from '../code'
import { linesIn, treeTo } from '../nodes'

const VERBATIM = new Set([...VERBATIM_BLOCKS, 'HorizontalRule', 'LinkReference'])
export function verbatimLines(state: EditorState, from: number, to: number): Set<number> {
  const found = new Set<number>()
  treeTo(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (!VERBATIM.has(node.name)) return true
      for (const { number } of linesIn(state, [node])) found.add(number)
      return false
    },
  })
  return found
}

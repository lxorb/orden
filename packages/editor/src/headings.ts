import type { EditorState } from '@codemirror/state'
import { given } from './given'
import { oncePerTree } from './nodes'

export const HEADING_LEVEL: Readonly<Record<string, number>> = {
  ATXHeading1: 1,
  ATXHeading2: 2,
  ATXHeading3: 3,
  ATXHeading4: 4,
  ATXHeading5: 5,
  ATXHeading6: 6,
}
export const headingLevel = (name: string): number | null => HEADING_LEVEL[name] ?? null
export { headingText } from '@orden/markdown/links'
export const numberHeadings = given(false)
const UNNUMBERED: ReadonlyMap<number, string> = new Map()
const numbered = oncePerTree((_, tree): ReadonlyMap<number, string> => {
  const found: { from: number; level: number }[] = []
  tree.iterate({
    enter: (node) => {
      const level = headingLevel(node.name)
      if (level === null) return node.type.isTop || node.type.is('BlockContext')
      found.push({ from: node.from, level })
      return false
    },
  })
  const top = found.reduce((least, heading) => Math.min(least, heading.level), 6)
  const numbers = new Map<number, string>()
  const counts = [0, 0, 0, 0, 0, 0]
  for (const { from, level } of found) {
    counts[level - 1] = (counts[level - 1] ?? 0) + 1
    counts.fill(0, level)
    numbers.set(from, counts.slice(top - 1, level).join('.'))
  }
  return numbers
})
export const headingNumbersOf = (state: EditorState) => (state.facet(numberHeadings) ? numbered(state) : UNNUMBERED)

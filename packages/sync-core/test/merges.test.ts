import { expect, test } from 'vitest'
import { mergedOn } from '../src/merged-on'

const BASE = ['alpha', 'bravo']
interface Side {
  words: string[]
  cut: string[]
  typed: string[]
}
function everySide(one: string, two: string): Side[] {
  const out: Side[] = []
  for (const cut of [[], ['alpha'], ['bravo'], BASE]) {
    const kept = BASE.filter((word) => !cut.includes(word))
    out.push({ words: kept, cut, typed: [] })
    for (let at = 0; at <= kept.length; at++) {
      const [before, after] = [kept.slice(0, at), kept.slice(at)]
      out.push({ words: [...before, one, ...after], cut, typed: [one] })
      for (let to = 0; to <= after.length; to++) {
        const words = [...before, one, ...after.slice(0, to), two, ...after.slice(to)]
        out.push({ words, cut, typed: [one, two] })
      }
    }
  }
  return out
}
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean)
const inOrder = (said: readonly string[], words: readonly string[]) => {
  const at = words.map((word) => said.indexOf(word)).filter((one) => one >= 0)
  return at.every((one, index) => index === 0 || one > (at[index - 1] ?? 0))
}
test.each([
  ['words of one line', ' ', ''],
  ['lines', '\n', '\n'],
  ['paragraphs', '\n\n', '\n'],
])(
  '%s that two sides typed and cut in every way are all there, whole, and merged again change nothing',
  (_, by, end) => {
    const text = (words: readonly string[]) => (words.length ? words.join(by) + end : '')
    const wrong: unknown[] = []
    for (const mine of everySide('kilo', 'lima')) {
      for (const theirs of everySide('romeo', 'sierra')) {
        const [base, local, remote] = [text(BASE), text(mine.words), text(theirs.words)]
        const merged = mergedOn(base, local, remote)
        const said = wordsIn(merged)
        const count = (word: string) => said.filter((one) => one === word).length
        const typed = [...mine.typed, ...theirs.typed]
        const left = BASE.filter((word) => !mine.cut.includes(word) && !theirs.cut.includes(word))
        const good =
          typed.every((word) => count(word) === 1) &&
          left.every((word) => count(word) > 0) &&
          !BASE.some((word) => mine.cut.includes(word) && theirs.cut.includes(word) && count(word) > 0) &&
          said.every((word) => typed.includes(word) || BASE.includes(word)) &&
          (by === ' ' ||
            (said.length === left.length + typed.length && inOrder(said, mine.words) && inOrder(said, theirs.words))) &&
          wordsIn(mergedOn(base, remote, local))
            .sort()
            .join() === [...said].sort().join() &&
          mergedOn(local, local, merged) === merged
        if (!good) wrong.push([base, local, remote, merged])
      }
    }
    expect(wrong).toEqual([])
  },
)

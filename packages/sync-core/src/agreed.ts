import { alike, wordEdits } from '@orden/rooms/diff'
import { tokens } from '@orden/rooms/words'

export const shared = (text: string, other: string): string =>
  wordEdits(text, other).reduceRight((left, { from, to }) => left.slice(0, from) + left.slice(to), text)
interface Word {
  readonly text: string
  readonly first: string
  readonly after: string
  readonly here: boolean
  readonly always: boolean
}
function wordsOf(text: string, always: boolean): Word[] {
  const said = [{ text: '', after: '' }]
  for (const one of tokens(text)) {
    const last = said.at(-1)
    if (one.trim() || !last) said.push({ text: one, after: '' })
    else last.after += one
  }
  return said.map((one) => ({ ...one, first: one.after, here: true, always }))
}
function wovenWith(woven: readonly Word[], next: string): Word[] {
  const words = wordsOf(next, false)
  const standing = woven.filter(({ here }) => here)
  const places = new Map(alike(standing, words).map(([at, there]) => [standing[at], there]))
  let from = 0
  const out = woven.flatMap((word) => {
    const at = places.get(word)
    const now = at === undefined ? undefined : words[at]
    if (at === undefined || !now) return [{ ...word, here: false, always: false }]
    const come = words.slice(from, at)
    from = at + 1
    return [...come, { ...word, after: now.after }]
  })
  return [...out, ...words.slice(from)]
}
export function agreed(file: string, first: string, ...later: readonly string[]): string {
  if (!later.length) return first
  const woven = later.reduce(wovenWith, wordsOf(first, true))
  const inFile = new Set(alike(woven, wordsOf(file, true)).map(([at]) => at))
  let [text, whole] = ['', true]
  for (const [at, word] of [...woven.entries()].reverse()) {
    if (word.always || inFile.has(at)) {
      text = word.text + (whole && word.here ? word.after : word.first) + text
      whole = word.here
    } else if (word.here) whole = false
  }
  return text
}

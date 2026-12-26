import { Text } from '@codemirror/state'
import type { Input } from '@lezer/common'
import { type LastOf, lastOf, NoteLines } from '@orden/markdown/comments'
import { frontMatterBlock } from '@orden/markdown/front-matter'

interface Stretch {
  before: string
  after: NoteLines
  stands: string
  closes: readonly { mark: string; at: number; said: boolean }[]
  inside: readonly number[]
}
const stretches = new WeakMap<Text, Stretch>()
const stretchesOf = (doc: Text): readonly Text[] => (doc.children ? doc.children.flatMap(stretchesOf) : [doc])
function readStretch(part: Text, before: string, reader: NoteLines, last: LastOf, from: number, start: number) {
  const closes: { mark: string; at: number; said: boolean }[] = []
  const inside: number[] = []
  let at = 0
  let next = 0
  const after = reader.goingOn(
    (mark) => {
      const where = last(mark)
      closes.push({ mark, at: next, said: where >= from + next })
      return where
    },
    Math.max(from, start),
  )
  for (const line of part.iterLines()) {
    next = at + line.length + 1
    if (from + at >= start) {
      if (after.inside !== null && line.includes('%%')) inside.push(at)
      after.line(line)
    }
    at = next
  }
  const read: Stretch = { before, after, stands: after.standing, closes, inside }
  stretches.set(part, read)
  return read
}
function linesInComments(doc: Text, text: string): ReadonlySet<number> {
  const start = /^\uFEFF?---/.test(text) ? (frontMatterBlock(text)?.to ?? 0) : 0
  const last = lastOf(text)
  const all = new Set<number>()
  let reader = new NoteLines(last, start)
  let stands = reader.standing
  let from = 0
  for (const part of stretchesOf(doc)) {
    const before = `${Math.max(0, start - from)} ${stands}`
    const known = stretches.get(part)
    const same =
      known?.before === before && known.closes.every(({ mark, at, said }) => last(mark) >= from + at === said)
    const read = same ? known : readStretch(part, before, reader, last, from, start)
    for (const at of read.inside) all.add(from + at)
    reader = read.after
    stands = read.stands
    from += part.length + 1
  }
  return all
}
const read = new WeakMap<object, ReadonlySet<number>>()
export function outsideComments(input: Input, lineStart: number): boolean {
  const { doc } = input as { doc?: Text }
  const known = read.get(doc ?? input)
  if (known) return !known.has(lineStart)
  const text = input.read(0, input.length)
  const inside = linesInComments(doc ?? Text.of(text.split('\n')), text)
  read.set(doc ?? input, inside)
  return !inside.has(lineStart)
}

import { Text } from '@codemirror/state'
import type { Input } from '@lezer/common'
import { NoteLines } from '@orden/markdown/comments'
import { type Below, belowIn } from '@orden/markdown/fences'
import { frontMatterBlock } from '@orden/markdown/front-matter'

interface Stretch {
  before: string
  after: NoteLines
  stands: string
  closes: readonly { mark: string; at: number; said: boolean }[]
  under: readonly Text[]
  inside: readonly number[]
}
const stretches = new WeakMap<Text, Stretch>()
const stretchesOf = (doc: Text): readonly Text[] => (doc.children ? doc.children.flatMap(stretchesOf) : [doc])
function readStretch(
  parts: readonly Text[],
  index: number,
  before: string,
  reader: NoteLines,
  below: Below,
  from: number,
  start: number,
) {
  const part = parts[index] ?? Text.empty
  const closes: { mark: string; at: number; said: boolean }[] = []
  const inside: number[] = []
  let at = 0
  let next = 0
  let reach = 0
  const asked: Below = {
    arriving: false,
    last(mark) {
      const where = below.last(mark)
      closes.push({ mark, at: next, said: where >= from + next })
      return where
    },
    *lines(at) {
      for (const line of below.lines(at)) {
        at += line.length + 1
        reach = Math.max(reach, at - from)
        yield line
      }
      reach = Infinity
    },
    leftOpen(...asked) {
      const open = below.leftOpen(...asked)
      if (open) reach = Infinity
      return open
    },
  }
  const after = reader.goingOn(asked, Math.max(from, start))
  for (const line of part.iterLines()) {
    next = at + line.length + 1
    if (from + at >= start) {
      if (after.inside !== null && line.includes('%%')) inside.push(at)
      after.line(line)
    }
    at = next
  }
  const under: Text[] = []
  const read: Stretch = { before, after, stands: after.standing, closes, under, inside }
  if (reach === Infinity) return read
  for (let to = at, one = index + 1; to < reach; one++) {
    const next = parts[one] ?? Text.empty
    under.push(next)
    to += next.length + 1
  }
  stretches.set(part, read)
  return read
}
function linesInComments(doc: Text, text: string): ReadonlySet<number> {
  const start = /^\uFEFF?---/.test(text) ? (frontMatterBlock(text)?.to ?? 0) : 0
  const below = belowIn(text)
  const parts = stretchesOf(doc)
  const all = new Set<number>()
  let reader = new NoteLines(below, start)
  let stands = reader.standing
  let from = 0
  for (const [index, part] of parts.entries()) {
    const before = `${Math.max(0, start - from)} ${stands}`
    const known = stretches.get(part)
    const same =
      known?.before === before &&
      known.closes.every(({ mark, at, said }) => below.last(mark) >= from + at === said) &&
      known.under.every((one, at) => parts[index + 1 + at] === one)
    const read = same ? known : readStretch(parts, index, before, reader, below, from, start)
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

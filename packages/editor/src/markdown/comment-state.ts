import type { Input } from '@lezer/common'
import { lastOf, type LastOf, NoteLines } from '@orden/markdown/comments'
import { frontMatterBlock } from '@orden/markdown/front-matter'

interface Read {
  reader: NoteLines
  at: number
}
const commentReaders = new WeakMap<Input, Read>()
const sameStart = new WeakMap<Input, { before: Input; upTo: number }>()
export function sameTextUpTo(input: Input, before: Input, upTo: number): void {
  sameStart.set(input, { before, upTo })
}
const frontMatterEnds = new WeakMap<Input, number>()
export function frontMatterEnd(input: Input): number {
  const kept = frontMatterEnds.get(input)
  if (kept !== undefined) return kept
  const opens = /^\uFEFF?---/.test(input.read(0, Math.min(4, input.length)))
  const end = opens ? (frontMatterBlock(input.read(0, input.length))?.to ?? 0) : 0
  frontMatterEnds.set(input, end)
  return end
}
const lasts = new WeakMap<Input, LastOf>()
const lastIn =
  (input: Input): LastOf =>
  (close) => {
    const last = lasts.get(input) ?? lastOf(input.read(0, input.length))
    lasts.set(input, last)
    return last(close)
  }
function readerFor(input: Input, at: number): Read {
  const last = lastIn(input)
  const same = sameStart.get(input)
  const earlier = same ? commentReaders.get(same.before) : undefined
  const sameFront = same && frontMatterEnd(input) === frontMatterEnd(same.before)
  if (sameFront && earlier && earlier.at <= same.upTo && earlier.at <= at) {
    const reader = earlier.reader.goingOn(last)
    if (reader) return { reader, at: earlier.at }
  }
  const start = frontMatterEnd(input)
  return { reader: new NoteLines(last, start), at: start }
}
export function commentsAt(input: Input, at: number): NoteLines {
  let held = commentReaders.get(input)
  if (!held || held.at > at) {
    held = readerFor(input, at)
    commentReaders.set(input, held)
  }
  if (at <= held.at) return held.reader
  const lines = input.read(held.at, at).split('\n')
  lines.pop()
  for (const line of lines) held.reader.line(line)
  held.at = at
  return held.reader
}

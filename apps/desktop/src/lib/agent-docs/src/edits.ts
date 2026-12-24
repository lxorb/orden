import { LIST_ITEM } from '@orden/markdown/links'
import { type Anchor, leadOf, oneEnding, type Place, readAnchor, resolve, type Selected } from './anchors'
import { isRecord } from '../../platform/src/api'
import { DocError } from './problem'

export interface Replacement {
  from: number
  to: number
  insert: string
}
type Doing = { kind: 'replace' | 'before' | 'after'; words: string } | { kind: 'delete' }
const WORDS = [
  ['replace', 'replace'],
  ['insert_before', 'before'],
  ['insert_after', 'after'],
] as const
export interface AgentEdit {
  at: Anchor
  doing: Doing
}
const MOST_EDITS = 500
function doingOf(edit: Record<string, unknown>): Doing {
  const said: Doing[] = WORDS.flatMap(([name, kind]) => {
    const words = edit[name]
    return typeof words === 'string' ? [{ kind, words: oneEnding(words) }] : []
  })
  if (edit.delete === true) said.push({ kind: 'delete' })
  const [only] = said
  if (!only || said.length > 1) {
    throw new DocError(
      'bad_edit',
      edit,
      'each edit does exactly one of replace, insert_before, insert_after and delete',
    )
  }
  return only
}
export function readEdits(value: unknown): AgentEdit[] {
  if (!Array.isArray(value) || !value.length) {
    throw new DocError('bad_edit', value, 'edits is a list of at least one edit')
  }
  if (value.length > MOST_EDITS) {
    throw new DocError('bad_edit', value.length, `at most ${MOST_EDITS} edits a call`)
  }
  return value.map((edit: unknown) => {
    if (!isRecord(edit)) throw new DocError('bad_edit', edit, 'an edit is an object')
    return { at: readAnchor(edit.at), doing: doingOf(edit) }
  })
}
function breaks(gap: number, before: string, after: string): string {
  let have = 0
  for (let at = before.length - 1; before[at] === '\n'; at--) have++
  for (let at = 0; after[at] === '\n'; at++) have++
  return '\n'.repeat(Math.max(0, gap - have))
}
function withKept(words: string, keep: string): string {
  const trimmed = words.replace(/\n+$/, '')
  if (keep.startsWith('\n')) return trimmed + keep
  const lines = trimmed.split('\n')
  const lead = leadOf(lines[0] ?? '').length
  const child = lines.findIndex((line, at) => at > 0 && (LIST_ITEM.exec(line)?.[1]?.length ?? 0) > lead)
  if (child < 1) return trimmed + keep
  return [...lines.slice(0, child - 1), `${lines[child - 1] ?? ''}${keep}`, ...lines.slice(child)].join('\n')
}
function gapOf(place: Place, words: string): number {
  if (place.shape === 'words') return 0
  if (place.shape === 'paragraph' || place.shape === 'edge') return 2
  return !words || LIST_ITEM.test(words.replace(/^\n+/, '')) ? 1 : 2
}
function indented(words: string, indent: string | undefined): string {
  if (!indent || words.replace(/^\n+/, '').startsWith(indent)) return words
  return words
    .split('\n')
    .map((line) => (line.trim() ? indent + line : line))
    .join('\n')
}
function placed(text: string, place: Place, doing: Doing): Replacement {
  const asked = doing.kind === 'delete' ? '' : indented(doing.words, place.indent)
  const gap = gapOf(place, asked)
  switch (doing.kind) {
    case 'replace': {
      const keep = place.keep && !asked.includes(place.keep.trim()) ? place.keep : ''
      return { from: place.from, to: place.to, insert: keep ? withKept(asked, keep) : asked }
    }
    case 'before':
    case 'after': {
      const at = doing.kind === 'before' ? place.from : (place.after ?? place.to)
      const edge = place.shape === 'edge'
      const atEnd = edge ? at === text.length : doing.kind === 'after'
      const above = (words: string) => (at === 0 ? words : breaks(gap, text.slice(0, at), words) + words)
      const below = (words: string) => (at === text.length ? words : words + breaks(gap, words, text.slice(at)))
      const apart = atEnd ? above(asked) : below(asked)
      const words = edge ? apart : atEnd ? below(apart) : above(apart)
      const ending = at === text.length && text.endsWith('\n') && !words.endsWith('\n')
      return { from: at, to: at, insert: ending ? `${words}\n` : words }
    }
    case 'delete': {
      if (place.shape === 'edge') {
        throw new DocError('bad_edit', place, 'the start and the end are places, not words')
      }
      if (!gap) return { from: place.from, to: place.to, insert: '' }
      let to = place.to
      while (to < text.length && text[to] === '\n' && to - place.to < gap) to++
      let from = place.from
      if (to === text.length) {
        while (from > 0 && text[from - 1] === '\n') from--
        if (from > 0 && text.endsWith('\n')) to = Math.max(from, to - 1)
      }
      return { from, to, insert: '' }
    }
  }
}
export interface Planned {
  edits: Replacement[]
  places: Place[]
}
export function plan(asked: readonly AgentEdit[], text: string, selected: Selected | null = null): Planned {
  const found = asked.map(({ at, doing }) => ({ at, doing, place: resolve(at, text, selected) }))
  const edits = found
    .map(({ at, doing, place }) => ({ at, change: placed(text, place, doing) }))
    .sort((one, other) => one.change.from - other.change.from || one.change.to - other.change.to)
  edits.forEach((after, index) => {
    const before = edits[index - 1]
    if (!before || after.change.from >= before.change.to) return
    throw new DocError('overlapping', [before.at, after.at], 'two of the edits change the same words')
  })
  return { edits: edits.map((one) => one.change), places: found.map((one) => one.place) }
}

import { isMarkdownPath, relativeTo } from '../../platform/src/api'
import { type Hit, Matcher } from '@orden/scan/search/match'
import { aKindOfLine, type Query, type Unit } from '@orden/scan/search/query'
import { type Change, changeOf, replaceIn } from '@orden/scan/search/replace'

function grouped(hits: readonly Hit[], by: 'path' | 'text'): Map<string, Hit[]> {
  const out = new Map<string, Hit[]>()
  for (const hit of hits) {
    const held = out.get(hit[by])
    if (held) held.push(hit)
    else out.set(hit[by], [hit])
  }
  return out
}
const linesOf = (hits: readonly Hit[] = []) => new Set(hits.map((hit) => hit.line))
function linesNow(now: readonly Hit[], chosen: readonly Hit[], leftOut: readonly Hit[]): Set<number> {
  const said = grouped(now, 'text')
  const spared = grouped(leftOut, 'text')
  const out = new Set<number>()
  for (const [text, held] of grouped(chosen, 'text')) {
    const here = linesOf(said.get(text))
    const wanted = linesOf(held)
    const twins = linesOf(spared.get(text))
    const still = [...wanted, ...twins].every((line) => here.has(line))
    const told = twins.size ? still && here.size === wanted.size + twins.size : still || here.size <= wanted.size
    if (told) for (const line of still ? wanted : here) out.add(line)
  }
  return out
}
type Words = Extract<Query, { kind: 'text' | 'content' }>
function phrased(query: Query): Query {
  if (query.kind === 'scope') return { ...query, of: phrased(query.of) }
  if (query.kind === 'any') return { ...query, of: query.of.map(phrased) }
  if (query.kind !== 'all') return query
  const out: Query[] = []
  for (let at = 0; at < query.of.length; at++) {
    const one = query.of[at]
    if (!one) continue
    const words = one.kind === 'scope' && oneLine(one.unit) ? one.of : one
    if (words.kind !== 'text' && words.kind !== 'content') {
      out.push(phrased(one))
      continue
    }
    let text = words.text
    for (let next = query.of[at + 1]; followsAs(next, words); next = query.of[++at + 1]) {
      text += ` ${next.text}`
    }
    const phrase: Query = { ...words, text }
    out.push(one.kind === 'scope' ? { ...one, of: phrase } : phrase)
  }
  return { ...query, of: out }
}
const followsAs = (next: Query | undefined, words: Words): next is Words =>
  (next?.kind === 'text' || next?.kind === 'content') && next.fold === words.fold
const oneLine = (unit: Unit): boolean => unit === 'line' || aKindOfLine(unit)
export async function changesFor(
  query: Query,
  hits: readonly Hit[],
  leftOut: readonly Hit[],
  replacement: string,
  root: string,
  textOf: (path: string) => Promise<string | null>,
): Promise<Change[]> {
  const matcher = new Matcher(phrased(query))
  const reader = new Matcher(query)
  const out: Change[] = []
  for (const [path, held] of grouped(hits, 'path')) {
    if (!isMarkdownPath(path)) continue
    const before = await textOf(path)
    if (before === null) continue
    const relative = relativeTo(root, path)
    const name = relative.split('/').pop() ?? relative
    const note = { path, relative, name, body: before }
    const spans = matcher.spans(note)
    if (!spans) continue
    const spared = leftOut.filter((hit) => hit.path === path)
    const lines = linesNow(reader.hits(note, Infinity), held, spared)
    const edits = replaceIn(before, spans, lines, replacement)
    if (edits) out.push(changeOf(path, before, edits))
  }
  return out
}

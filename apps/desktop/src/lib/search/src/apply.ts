import { isMarkdownPath, relativeTo } from '../../platform/src/api'
import { type Hit, Matcher } from '@orden/scan/search/match'
import type { Query } from '@orden/scan/search/query'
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
export async function changesFor(
  query: Query,
  hits: readonly Hit[],
  leftOut: readonly Hit[],
  replacement: string,
  root: string,
  textOf: (path: string) => Promise<string | null>,
): Promise<Change[]> {
  const matcher = new Matcher(query)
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
    const lines = linesNow(matcher.hits(note, Infinity), held, spared)
    const edits = replaceIn(before, spans, lines, replacement)
    if (edits) out.push(changeOf(path, before, edits))
  }
  return out
}

import { nameOf, relativeTo } from '../../platform/src/api'
import { type Hit, Matcher } from '@orden/scan/search/match'
import type { Query } from '@orden/scan/search/query'
import { type Change, changeOf, replaceIn } from '@orden/scan/search/replace'

const linesSaying = (hits: readonly Hit[], text: string) =>
  new Set(hits.filter((hit) => hit.text === text).map((hit) => hit.line))
function linesNow(now: readonly Hit[], chosen: readonly Hit[], leftOut: readonly Hit[]): Set<number> {
  const out = new Set<number>()
  for (const text of new Set(chosen.map((hit) => hit.text))) {
    const here = linesSaying(now, text)
    const wanted = linesSaying(chosen, text)
    const twins = linesSaying(leftOut, text)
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
  for (const path of new Set(hits.map((hit) => hit.path))) {
    const body = await textOf(path)
    if (body === null) continue
    const note = { path, relative: relativeTo(root, path), name: nameOf(path), body }
    const inIt = (some: readonly Hit[]) => some.filter((hit) => hit.path === path)
    const lines = linesNow(matcher.hits(note, Infinity), inIt(hits), inIt(leftOut))
    const edits = replaceIn(body, matcher.spans(note) ?? [], lines, replacement)
    if (edits) out.push(changeOf(path, body, edits))
  }
  return out
}

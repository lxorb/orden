import { workspaceNotes } from '@orden/contracts'
import { withoutCode } from '@orden/markdown/links'
import { sought } from '@orden/markdown/words'
import { type Hit, shownWhole } from '@orden/scan/search/match'
import { parseQuery } from '@orden/scan/search/query'
import { isMarkdownPath, within } from '../../platform/src/api'
import type { links, Reference } from './links.svelte'
import { services } from './services'

const MOST_MENTIONS = 200
export async function heldBy(root: string, words: string, most: number): Promise<Hit[]> {
  const query = parseQuery(`"${words.replace(/(["\\])/g, '\\$1')}"`)
  const answer = await services().search(root, query, most, workspaceNotes().leftOut(root))
  return answer.ended === 'whole' ? answer.hits : answer.some
}
const LINKED_TEXT = /!?\[\[[^\]\n]*\]\]|!?\[[^\]\n]*\]\([^)\n]*\)/g
const prose = (line: string): string => withoutCode(line).replace(LINKED_TEXT, ' ')
function standsAlone(line: string, name: string): boolean {
  const word = /[\p{L}\p{N}]/u
  let at = line.indexOf(name)
  while (at !== -1) {
    const before = line[at - 1]
    const after = line[at + name.length]
    if (!(before && word.test(before)) && !(after && word.test(after))) return true
    at = line.indexOf(name, at + 1)
  }
  return false
}
export async function unlinked(index: typeof links, path: string, root: string): Promise<Reference[]> {
  const relative = index.relative(path)
  const written = index.saidAs(path)
  if (!relative || !written.length) return []
  const linked = new Set(index.backlinks(path).map((reference) => `${reference.path}\0${reference.line}`))
  const needles = written.map(sought)
  const read: Record<string, Promise<string[] | undefined>> = {}
  const linesOf = (at: string) => (read[at] ??= index.readNote(at).then((words) => words?.split('\n')))
  const lineOf = async ({ path: at, line, text }: Reference) =>
    (shownWhole(text) || !isMarkdownPath(at) ? null : (await linesOf(at))?.[line]) ?? text
  for (let most = MOST_MENTIONS; ; most *= 4) {
    const found = await Promise.all(written.map((one) => heldBy(root, one, most)))
    const others = found.flat().flatMap(({ path: at, name, line, text }): [string, Reference][] => {
      const place = within(root, at) ?? at
      const key = `${place}\0${line}`
      return place === relative || linked.has(key) ? [] : [[key, { path: place, name, line, text }]]
    })
    const once = Object.values(Object.fromEntries(others))
    const said = await Promise.all(once.map(async (one) => ({ one, words: await lineOf(one) })))
    const rows = said.flatMap(({ one, words }) => {
      const folded = sought(prose(words))
      return needles.some((needle) => standsAlone(folded, needle)) ? [one] : []
    })
    if (rows.length >= MOST_MENTIONS || found.every((hits) => hits.length < most))
      return rows.slice(0, MOST_MENTIONS * written.length)
  }
}

import { foldName } from '@orden/markdown/links'
import { wordsOnly } from '@orden/markdown/tags'
import { asWords } from '@orden/markdown/words'
import { nameOf, parsed } from '../../platform/src/api'
import { BLOCK_EMBED, graphLinks } from './block-links'
import { flattenedLine } from './counted'
import { dayOf, noteText } from './meta'
import { Names, pageLink, safeNames } from './names'
import type { ImportPlan, Planned } from './plan'
import { list, type Said, text, written } from './said'
import type { Source } from './sources'
import { monthOf } from './words'

const ALONE = new RegExp(`^\\s*${BLOCK_EMBED.source}\\s*$`, 'i')
interface Graph {
  known: ReadonlyMap<string, string>
  under: ReadonlyMap<string, unknown>
  counted: () => void
}
export async function readRoam(sources: readonly Source[]): Promise<ImportPlan> {
  const names = new Names()
  const files: Planned[] = []
  const skipped: string[] = []
  let flattened = 0
  for (const source of sources) {
    const pages = list(parsed(await source.text())).filter((one) => 'title' in one)
    if (!pages.length) skipped.push(source.path)
    const graph: Graph = { ...blocksIn(pages), counted: () => (flattened += 1) }
    for (const page of pages) {
      const said = text(page.title)
      if (!said) continue
      const day = dayName(said)
      const path = day ? `Journals/${day}` : safeNames(said.split('/'))
      files.push({
        kind: 'note',
        path: names.free(`${path}.md`),
        text: noteText(nameOf(path), linesOf(page.children, 0, graph, new Set()).join('\n'), {
          date: dayOf(page['create-time']),
          updated: dayOf(page['edit-time']),
          extra: !day && foldName(said) !== foldName(path) ? [['aliases', [said]]] : [],
        }),
      })
    }
  }
  return { format: 'roam', files, lost: flattenedLine(flattened), skipped }
}
function blocksIn(pages: readonly Said[]): Pick<Graph, 'known' | 'under'> {
  const known = new Map<string, string>()
  const under = new Map<string, unknown>()
  const walk = (block: Said) => {
    const uid = written(block.uid)
    const said = written(block.string)
    if (uid && said) known.set(uid, said)
    if (uid && block.children) under.set(uid, block.children)
    list(block.children).forEach(walk)
  }
  pages.flatMap((page) => list(page.children)).forEach(walk)
  return { known, under }
}
function linesOf(blocks: unknown, depth: number, graph: Graph, embedding: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const block of list(blocks)) {
    const said = written(block.string)
    const uid = written(block.uid)
    const here = uid ? new Set([...embedding, uid]) : embedding
    const embedded = ALONE.exec(said)?.[1]
    const words = roamText(said, graph.known, graph.counted, new Set(uid ? [uid] : []), pageLink)
    const indent = '  '.repeat(depth)
    const heading = depth === 0 ? Number(block.heading) : 0
    let next = depth
    if (words.trim()) {
      if (heading >= 1 && heading <= 6) {
        if (out.length && out.at(-1) !== '') out.push('')
        out.push(`${'#'.repeat(heading)} ${words}`, '')
      } else {
        out.push(`${indent}- ${itemText(words, `${indent}  `)}`)
        next = depth + 1
      }
    }
    const inside =
      embedded && graph.known.has(embedded) && !here.has(embedded)
        ? linesOf(graph.under.get(embedded), next, graph, new Set([...here, embedded]))
        : []
    for (const line of [...inside, ...linesOf(block.children, next, graph, here)]) out.push(line)
  }
  return out
}
const itemText = (words: string, indent: string): string =>
  words
    .replace(/^(\s*```[^\n]*\n[\s\S]*?[^\n])```\s*$/, '$1\n```')
    .split('\n')
    .map((line, at) => (at && line.trim() ? `${indent}${line}` : line))
    .join('\n')
const asWritten = (name: string, shown: string | null = null, embed = false): string =>
  `${embed ? '!' : ''}[[${name}${shown === null ? '' : `|${shown}`}]]`
export function roamText(
  said: string,
  known: ReadonlyMap<string, string> = new Map(),
  counted: () => void = () => undefined,
  showing: ReadonlySet<string> = new Set(),
  link: typeof pageLink = asWritten,
): string {
  const graph = {
    page: (name: string, words: string | null = null, embed = false) =>
      link(dayName(name.trim()) ?? name, words, embed),
    block: (uid: string, words?: string) => {
      const block = known.get(uid)
      if (block === undefined || showing.has(uid)) return null
      counted()
      return words ?? roamText(block, known, counted, new Set([...showing, uid]), link)
    },
  }
  return wordsOnly(said, (plain) =>
    graphLinks(
      asWords(plain)
        .replace(/\{\{(?:\[\[)?TODO(?:\]\])?\}\}\s*/g, '[ ] ')
        .replace(/\{\{(?:\[\[)?DONE(?:\]\])?\}\}\s*/g, '[x] ')
        .replace(/\{\{\[\[([^\]]+)\]\]\}\}/g, '$1')
        .replace(/(?<![\w_])__(?=\S)([^_\n]+?)__(?![\w_])/g, '*$1*'),
      graph,
    ),
  )
}
export function dayName(title: string): string | null {
  const [, month, day, year] = /^([A-Z][a-z]+)\s+(\d{1,2})(?:st|nd|rd|th),\s+(\d{4})$/.exec(title) ?? []
  return year ? dayOf(`${year}-${monthOf(month)}-${day}`) : null
}

import { isPagesTarget } from '@orden/markdown/links'
import { holderOf, paperOf } from '@orden/markdown/pages'
import type { Hit, Matcher } from '@orden/scan/search/match'
import type { PapersHeld } from '@orden/scan/search/warmth'
import { unawaited } from '@orden/contracts'
import { forReader, movedTo, nameOf, within } from '../../platform/src/api'
import {
  type AsSeen,
  forgetPaperText,
  keepPaperText,
  paperFiles,
  paperText,
  type PaperText,
  sameAsSeen,
} from './text-cache'

export interface Paper extends Readonly<AsSeen> {
  path: string
  read: boolean
  words: PaperText | null
}
const papers = new Map<string, Paper>()
const IN_MEMORY = 4_000_000
const WINDOW = 180
const BEFORE = 60
let shown: { root: string; done: Promise<void> } | null = null
let turn: Promise<void> = Promise.resolve()
let followed = 0
const inTurn = (work: () => Promise<void>): Promise<void> => (turn = turn.then(work, work))
const under = (at: string): Paper[] => [...papers.values()].filter((one) => within(at, one.path) !== null)
const charactersIn = (some: Iterable<Paper>): number => {
  let sum = 0
  for (const one of some) sum += one.words?.characters ?? 0
  return sum
}
function hold(paper: Paper, words: PaperText): void {
  paper.read = true
  paper.words = words
  let left = charactersIn(papers.values()) - IN_MEMORY
  if (left <= 0) return
  const here = new Set(shown ? under(shown.root) : [])
  const goes = (one: Paper) => (here.has(one) ? 0 : IN_MEMORY) + (one.words?.characters ?? 0)
  for (const one of [...papers.values()].sort((a, b) => goes(b) - goes(a))) {
    if (left <= 0) return
    left -= one.words?.characters ?? 0
    one.words = null
  }
}
export function paperFromStore(path: string): Promise<void> {
  const before = followed
  return inTurn(async () => {
    const words = papers.get(path)?.words ? null : await paperText(forReader(path))
    const known = papers.get(path)
    if (!words || (known ? !sameAsSeen(words, known) : before !== followed)) return
    const paper = known ?? { path, modified: words.modified, mark: words.mark, read: true, words }
    papers.set(path, paper)
    hold(paper, words)
    if (words.mark === undefined && paper.mark !== undefined) await keepPaperText({ ...words, mark: paper.mark })
  })
}
export function papersFor(root: string): Promise<void> {
  if (shown?.root !== root) shown = { root, done: fromStore(root) }
  return shown.done
}
async function fromStore(root: string): Promise<void> {
  for (const file of await paperFiles()) {
    if (within(root, file.path) === null) continue
    if (charactersIn(under(root)) + file.size > IN_MEMORY) break
    await paperFromStore(file.path)
  }
  told()
}
export function papersListed(root: string, listed: ReadonlyMap<string, AsSeen>): Promise<void> {
  for (const paper of under(root)) {
    const now = listed.get(paper.path)
    if (!now || !sameAsSeen(paper, now)) papers.delete(paper.path)
  }
  for (const [path, { modified, mark }] of listed) {
    if (!papers.has(path)) papers.set(path, { path, modified, mark, read: false, words: null })
  }
  told()
  return inTurn(async () => {
    for (const { path } of await paperFiles()) {
      if (within(root, path) === null || listed.has(path)) continue
      papers.delete(path)
      await forgetPaperText(path)
    }
  })
}
export function* papersUnread(root: string): Generator<Paper> {
  for (const paper of papers.values()) if (!paper.read && within(root, paper.path) !== null) yield paper
}
export const paperRead = (paper: Paper, words: PaperText | null): Promise<void> =>
  inTurn(async () => {
    paper.read = true
    if (!words || papers.get(paper.path) !== paper) return
    hold(paper, words)
    told()
    await keepPaperText({ ...words, path: paper.path })
  })
const withPaper = (path: string): string[] => (isPagesTarget(path) ? [path, paperOf(path)] : [path])
export function paperGone(path: string): void {
  for (const at of withPaper(path)) follow(at, () => null)
}
export function paperMoved(from: string, to: string): void {
  const into = withPaper(to)
  for (const [index, at] of withPaper(from).entries()) follow(at, (path) => movedTo(path, at, into[index] ?? to))
}
function follow(at: string, whither: (path: string) => string | null): void {
  followed += 1
  for (const paper of under(at)) {
    const to = whither(paper.path)
    papers.delete(paper.path)
    if (to === null) continue
    paper.path = to
    papers.set(to, paper)
  }
  told()
  unawaited(
    inTurn(async () => {
      for (const { path } of await paperFiles()) {
        if (within(at, path) === null) continue
        const to = whither(path)
        const words = to === null ? null : await paperText(forReader(path))
        await forgetPaperText(path)
        if (to !== null && words) await keepPaperText({ ...words, path: to })
      }
    }),
  )
}
let hearing: ((held: PapersHeld) => void) | null = null
export function hearPapers(hear: (held: PapersHeld) => void): void {
  hearing = hear
  if (papers.size) told()
}
function told(): void {
  const read = [...papers.values()].filter((one) => one.words)
  hearing?.({ papers: read.length, characters: charactersIn(read), cap: IN_MEMORY })
}
function windowOf(body: string, from: number): { text: string; at: number } {
  const start = Math.max(0, from - BEFORE)
  const cut = body.slice(start, start + WINDOW)
  const lead = cut.length - cut.trimStart().length
  return { text: cut.trim(), at: from - start - lead }
}
export function searchPapers(root: string, matcher: Matcher, limit: number, excluded: readonly string[] = []): Hit[] {
  const out: Hit[] = []
  for (const { path, words } of papers.values()) {
    const relative = words && within(root, path)
    if (!relative || excluded.some((one) => within(one, relative) !== null)) continue
    const name = holderOf(nameOf(relative)) ?? nameOf(relative)
    for (const [page, body] of words.pages) {
      if (out.length >= limit) return out
      const spans = body.trim() ? matcher.spans({ path, relative, name, body }) : null
      if (!spans) continue
      const first = spans[0]
      const { text, at } = first ? windowOf(body, first.from) : { text: body.slice(0, WINDOW).trim(), at: -1 }
      const length = first ? first.to - first.from : 0
      out.push({
        path,
        name,
        page,
        line: 0,
        text,
        ranges: at >= 0 && length > 0 ? [{ from: at, to: at + length }] : [],
      })
    }
  }
  return out
}

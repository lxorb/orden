import { keptAway } from '../../away/src/api'
import { protection } from '../../protect/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { SvelteMap } from 'svelte/reactivity'
import type { EditorView } from '@orden/editor'
import { taskAt } from '@orden/markdown/tasks'
import { revealPanel, workspace } from '../../workspace/src/api'
import { isScratchpad, scratchpadHits } from '../../scratchpad/src/api'
import type { Hit } from '@orden/scan/search/match'
import type { Found } from '@orden/scan/search/walk'
import { type Ended, endedAs, isEmpty, parseQuery, phrased } from '@orden/scan/search/query'
import {
  onceLoaded,
  type SearchOrdering,
  type SearchSort,
  type SyncFileOp,
  whenPortProvided,
  pressLoaded,
} from '@orden/contracts'
import { asWritten, selectedWords } from './seed'
import { searchSpace } from './space'
import { isMarkdownPath, isRecord, Kept, movedTo, whenQuiet, within, quietly } from '../../platform/src/api'

const applying = onceLoaded(() => import('./apply'))
const WAIT = 140
const MOST = 200
const SHORTEST = 2
export const hitKey = (hit: Hit) => `${hit.path}:${hit.page ?? ''}:${hit.line}`
const wordsKey = (hit: Hit) => `${hit.path}\n${hit.text.slice(taskAt(hit.text)?.marker ?? 0)}`
const SORTS: readonly SearchSort[] = ['relevance', 'name', 'modified', 'created']
function orderingIn(saved: unknown): SearchOrdering {
  const held: Record<string, unknown> = isRecord(saved) ? saved : {}
  return { sort: SORTS.find((one) => one === held.sort) ?? 'relevance', descending: held.descending === true }
}
class Search {
  text = $state('')
  found = $state.raw<Hit[]>([])
  private foundFor = $state('')
  loose = $state.raw<Hit[]>([])
  running = $state(false)
  ended = $state<Ended>('whole')
  private opened = $state(false)
  readonly writable = $derived(canWriteAt(workspace.activeSpace?.root ?? ''))
  readonly replacing = $derived(this.opened && this.writable)
  replacement = $state('')
  archived = $state(false)
  private readonly skipped = new SvelteMap<string, string>()
  private anew = false
  private readonly asking = whenQuiet(() => void this.run(), WAIT)
  private round = 0
  private about: string | null = null
  readonly query = $derived(this.replacing ? phrased(parseQuery(this.text)) : parseQuery(this.text))
  readonly asks = $derived(this.text.trim().length >= SHORTEST && !isEmpty(this.query))
  readonly hits = $derived(
    [...this.inOrder(this.found), ...this.inOrder(this.loose)].filter((hit) => !protection.locked(hit.path)),
  )
  private readonly sorted = new Kept('orden:search-sort', orderingIn)
  get ordering(): SearchOrdering {
    return this.sorted.value
  }
  private readonly dated = $derived.by(() => new Map(workspace.files.map((one) => [one.path, one])))
  showArchived(shown: boolean) {
    if (this.archived === shown) return
    this.archived = shown
    void this.run()
  }
  setSort(sort: SearchSort) {
    this.sorted.change((now) => ({ sort, descending: now.sort === sort && !now.descending }))
  }
  private inOrder(hits: readonly Hit[]): readonly Hit[] {
    const { sort, descending } = this.ordering
    if (sort === 'relevance') return hits
    const { dated } = this
    const way = descending ? -1 : 1
    return [...hits].sort((one, other) => {
      const first =
        sort === 'name'
          ? one.name.localeCompare(other.name, undefined, { sensitivity: 'base' })
          : (dated.get(one.path)?.[sort] ?? 0) - (dated.get(other.path)?.[sort] ?? 0)
      return first * way || one.path.localeCompare(other.path) || one.line - other.line
    })
  }
  readonly chosen = $derived(
    this.found.filter(
      (hit) =>
        this.foundFor === this.text &&
        !protection.locked(hit.path) &&
        hit.tab === undefined &&
        isMarkdownPath(hit.path) &&
        !isScratchpad(hit.path) &&
        this.keeps(hit),
    ),
  )
  keeps(hit: Hit): boolean {
    return !hit.bare && this.skipped.get(hitKey(hit)) !== wordsKey(hit)
  }
  toggle(hit: Hit) {
    if (this.keeps(hit)) this.skipped.set(hitKey(hit), wordsKey(hit))
    else this.skipped.delete(hitKey(hit))
  }
  ask(text: string) {
    this.anew ||= text !== this.text
    this.text = text
    this.about = workspace.activeSpace?.root ?? null
    this.round++
    this.running = this.asks
    if (this.asks) this.asking()
    else void this.run()
  }
  toggleReplace() {
    this.opened = !this.opened
    this.skipped.clear()
    void this.run()
  }
  closeReplace() {
    if (this.opened) this.toggleReplace()
  }
  clear() {
    this.text = ''
    this.about = null
    this.skipped.clear()
    void this.run()
  }
  forSpace(root: string | null) {
    if (this.about !== root) this.clear()
  }
  follow(op: SyncFileOp) {
    if (op.op === 'created' || !this.asks) return
    const left = op.op === 'moved' ? op.from : op.path
    if (op.op === 'moved')
      for (const [key, words] of this.skipped) {
        const ends = words.indexOf('\n')
        const now = movedTo(words.slice(0, ends), op.from, op.to)
        if (now !== null) this.skipped.set(key, now + words.slice(ends))
      }
    if (this.running || [...this.found, ...this.loose].some((hit) => within(left, hit.path) !== null)) this.asking()
  }
  private async run() {
    this.asking.cancel()
    const round = ++this.round
    this.foundFor = this.text
    this.found = []
    this.loose = []
    this.ended = 'whole'
    const root = workspace.activeSpace?.root
    this.running = this.asks && root !== undefined
    if (!this.asks || root === undefined) return
    if (this.anew) this.skipped.clear()
    this.anew = false
    const ended = (await this.walk(root, round).catch(quietly)) ?? 'unread'
    if (round !== this.round) return
    this.ended = ended
    this.running = false
  }
  private async walk(root: string, round: number): Promise<Ended> {
    const { query, replacing } = this
    const leftOut = new Set(this.skipped.values())
    const excluded = this.archived ? workspace.excluded.of(root) : workspace.leftOutOf(root)
    const hear = ({ hits, loose }: Found) => {
      if (round !== this.round) return
      for (const hit of hits) if (leftOut.has(wordsKey(hit))) this.skipped.set(hitKey(hit), wordsKey(hit))
      if (hits.length) this.found = [...this.found, ...hits]
      if (loose.length) this.loose = [...this.loose, ...loose]
    }
    const { fuzzyTerms } = await import('@orden/scan/search/fuzzy')
    const { Matcher } = await import('@orden/scan/search/match')
    const { unsavedHits } = await import('./unsaved-hits')
    const matcher = new Matcher(query)
    hear({ hits: unsavedHits(matcher, workspace.activeSpaceId, MOST), loose: [] })
    if (!replacing) hear({ hits: await scratchpadHits(matcher, MOST), loose: [] })
    const terms = replacing ? [] : fuzzyTerms(query)
    const ended = await searchSpace({ root, query, terms, limit: MOST, excluded, endsEarlier: true }, hear)
    return endedAs(matcher.ended, ended)
  }
  async replace() {
    const root = workspace.activeSpace?.root
    const { chosen, query, replacement } = this
    if (!root || !chosen.length) return
    this.running = true
    const leftOut = this.found.filter((hit) => !chosen.includes(hit))
    this.found = leftOut
    try {
      const { changesFor } = await pressLoaded(applying)
      await keptAway.bringAhead([...new Set(chosen.map((hit) => hit.path))])
      const changes = await changesFor(query, chosen, leftOut, replacement, root, (path) => workspace.noteText(path))
      await workspace.replaceInNotes(changes)
    } finally {
      await this.run()
    }
  }
}
export const search = new Search()
whenPortProvided('workspace.view', (view) => view.follow((op) => search.follow(op)))
export function searchFrom(view: EditorView | undefined): void {
  const words = view?.hasFocus ? selectedWords(view.state) : null
  if (words) search.ask(asWritten(words))
  revealPanel('search')
}
export function showSearch(text: string): void {
  workspace.showPanel('search')
  search.ask(text)
}

import { protection } from '../../protect/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { SvelteMap } from 'svelte/reactivity'
import type { EditorView } from '@orden/editor'
import { taskAt } from '@orden/markdown/tasks'
import { revealPanel, workspace } from '../../workspace/src/api'
import { isScratchpad, scratchpadHits } from '../../scratchpad/src/api'
import type { Hit } from '@orden/scan/search/match'
import { type Ended, endedAs, isEmpty, parseQuery, phrased } from '@orden/scan/search/query'
import { type SearchOrdering, type SearchSort, type SyncFileOp, whenPortProvided } from '@orden/contracts'
import { asWritten, selectedWords } from './seed'
import { searchSpace } from './space'
import { isMarkdownPath, isBoolean, isRecord, Kept, movedTo, whenQuiet, within } from '../../platform/src/api'

const WAIT = 140
const MOST = 200
const SHORTEST = 2
export const hitKey = (hit: Hit) => `${hit.path}:${hit.page ?? ''}:${hit.line}`
const wordsKey = (hit: Hit) => `${hit.path}\n${hit.text.slice(taskAt(hit.text)?.marker ?? 0)}`
const AS_ASKED: SearchOrdering = { sort: 'relevance', descending: false }
const SORTS: readonly SearchSort[] = ['relevance', 'name', 'modified', 'created']
function orderingIn(saved: unknown): SearchOrdering {
  if (!isRecord(saved)) return { ...AS_ASKED }
  const sort = SORTS.find((one) => one === saved.sort)
  return {
    sort: sort ?? AS_ASKED.sort,
    descending: isBoolean(saved.descending) ? saved.descending : false,
  }
}
class Search {
  text = $state('')
  found = $state.raw<Hit[]>([])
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
  private readonly typed = $derived(parseQuery(this.text))
  readonly query = $derived(this.replacing ? phrased(this.typed) : this.typed)
  readonly asks = $derived(this.text.trim().length >= SHORTEST && !isEmpty(this.query))
  private readonly open = $derived(protection.any ? (hit: Hit) => !protection.locked(hit.path) : () => true)
  readonly hits = $derived([...this.inOrder(this.found), ...this.inOrder(this.loose)].filter(this.open))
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
  private inOrder<T extends Hit>(hits: readonly T[]): T[] {
    const { sort, descending } = this.ordering
    if (sort === 'relevance') return [...hits]
    const dated = this.dated
    const at = (hit: Hit) => {
      if (sort === 'name') return 0
      const entry = dated.get(hit.path)
      return (sort === 'modified' ? entry?.modified : entry?.created) ?? 0
    }
    const way = descending ? -1 : 1
    return [...hits].sort((one, other) => {
      const first =
        sort === 'name' ? one.name.localeCompare(other.name, undefined, { sensitivity: 'base' }) : at(one) - at(other)
      return first * way || one.path.localeCompare(other.path) || one.line - other.line
    })
  }
  readonly chosen = $derived(
    this.found.filter(
      (hit) =>
        this.open(hit) &&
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
    if (this.replacing) this.closeReplace()
    else {
      this.opened = true
      void this.run()
    }
  }
  closeReplace() {
    if (!this.opened) return
    this.opened = false
    this.skipped.clear()
    void this.run()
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
    this.found = []
    this.loose = []
    this.ended = 'whole'
    const root = workspace.activeSpace?.root
    this.running = this.asks && root !== undefined
    if (!this.asks || root === undefined) return
    if (this.anew) this.skipped.clear()
    this.anew = false
    const ended = await this.walk(root, round).catch((): Ended => 'unread')
    if (round !== this.round) return
    this.ended = ended
    this.running = false
  }
  private async walk(root: string, round: number): Promise<Ended> {
    const leftOut = new Set(this.skipped.values())
    const { fuzzyTerms } = await import('@orden/scan/search/fuzzy')
    const terms = this.replacing ? [] : fuzzyTerms(this.query)
    const excluded = this.archived ? workspace.excluded.of(root) : workspace.leftOutOf(root)
    const { Matcher } = await import('@orden/scan/search/match')
    const matcher = new Matcher(this.query)
    const { unsavedHits } = await import('./unsaved-hits')
    const unsaved = unsavedHits(matcher, workspace.activeSpaceId, MOST)
    const pad = this.replacing ? [] : await scratchpadHits(matcher, MOST)
    if (round === this.round && (unsaved.length || pad.length)) this.found = [...unsaved, ...pad]
    const ended = await searchSpace(
      root,
      this.query,
      terms,
      MOST,
      (batch) => {
        if (round !== this.round) return
        for (const hit of batch.hits) if (leftOut.has(wordsKey(hit))) this.skipped.set(hitKey(hit), wordsKey(hit))
        if (batch.hits.length) this.found = [...this.found, ...batch.hits]
        if (batch.loose.length) this.loose = [...this.loose, ...batch.loose]
      },
      excluded,
      true,
    )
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
      const { changesFor } = await import('./apply')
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

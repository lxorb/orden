import { protection } from '../../protect/src/api'
import { SvelteMap } from 'svelte/reactivity'
import type { EditorView } from '@orden/editor'
import { taskAt } from '@orden/markdown/tasks'
import { revealPanel, workspace } from '../../workspace/src/api'
import { isScratchpad, scratchpadHits } from '../../scratchpad/src/api'
import type { Hit } from '@orden/scan/search/match'
import { isEmpty, parseQuery } from '@orden/scan/search/query'
import type { SearchOrdering, SearchSort } from '@orden/contracts'
import { asWritten, selectedWords } from './seed'
import { searchSpace } from './space'
import { isMarkdownPath, isBoolean, isRecord, keepJson, stored, whenQuiet } from '../../platform/src/api'

const WAIT = 140
const MOST = 200
const SHORTEST = 2
export const hitKey = (hit: Hit) => `${hit.path}:${hit.page ?? ''}:${hit.line}`
const wordsKey = (hit: Hit) => `${hit.path}\n${hit.text.slice(taskAt(hit.text)?.marker ?? 0)}`
const SORT_KEY = 'orden:search-sort'
const AS_ASKED: SearchOrdering = { sort: 'relevance', descending: false }
const SORTS: readonly SearchSort[] = ['relevance', 'name', 'modified', 'created']
function readOrdering(): SearchOrdering {
  const saved = stored(SORT_KEY)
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
  replacing = $state(false)
  replacement = $state('')
  archived = $state(false)
  private readonly skipped = new SvelteMap<string, string>()
  private anew = false
  private readonly asking = whenQuiet(() => void this.run(), WAIT)
  private round = 0
  private about: string | null = null
  readonly query = $derived(parseQuery(this.text))
  readonly asks = $derived(this.text.trim().length >= SHORTEST && !isEmpty(this.query))
  private readonly open = $derived(protection.any ? (hit: Hit) => !protection.locked(hit.path) : () => true)
  readonly hits = $derived([...this.inOrder(this.found), ...this.inOrder(this.loose)].filter(this.open))
  ordering = $state<SearchOrdering>(readOrdering())
  private readonly dated = $derived.by(() => new Map(workspace.files.map((one) => [one.path, one])))
  showArchived(shown: boolean) {
    if (this.archived === shown) return
    this.archived = shown
    if (this.asks) void this.run()
  }
  setSort(sort: SearchSort) {
    const descending = this.ordering.sort === sort ? !this.ordering.descending : false
    this.ordering = { sort, descending }
    keepJson(SORT_KEY, this.ordering)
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
    this.asking.cancel()
    this.round++
    if (!this.asks) {
      this.empty()
      this.running = false
      return
    }
    this.running = true
    this.asking()
  }
  toggleReplace() {
    this.replacing = !this.replacing
    if (!this.replacing) this.skipped.clear()
  }
  closeReplace() {
    if (!this.replacing) return
    this.replacing = false
    this.skipped.clear()
  }
  clear() {
    this.asking.cancel()
    this.round++
    this.text = ''
    this.about = null
    this.empty()
    this.running = false
    this.skipped.clear()
  }
  private empty() {
    this.found = []
    this.loose = []
  }
  forSpace(root: string | null) {
    if (this.about !== root) this.clear()
  }
  private async run() {
    const round = ++this.round
    const root = workspace.activeSpace?.root
    if (!root) {
      this.running = false
      return
    }
    this.running = true
    this.empty()
    if (this.anew) this.skipped.clear()
    this.anew = false
    const leftOut = new Set(this.skipped.values())
    const { fuzzyTerms } = await import('@orden/scan/search/fuzzy')
    const terms = this.replacing ? [] : fuzzyTerms(this.query)
    const excluded = this.archived ? workspace.excluded.of(root) : workspace.leftOutOf(root)
    const { unsavedHits } = await import('./unsaved-hits')
    const unsaved = unsavedHits(this.query, workspace.activeSpaceId, MOST)
    const pad = this.replacing ? [] : await scratchpadHits(this.query, MOST)
    if (round === this.round && (unsaved.length || pad.length)) this.found = [...unsaved, ...pad]
    await searchSpace(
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
    )
    if (round === this.round) this.running = false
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
export function searchFrom(view: EditorView | undefined): void {
  const words = view?.hasFocus ? selectedWords(view.state) : null
  if (words) search.ask(asWritten(words))
  revealPanel('search')
}
export function showSearch(text: string): void {
  workspace.showPanel('search')
  search.ask(text)
}

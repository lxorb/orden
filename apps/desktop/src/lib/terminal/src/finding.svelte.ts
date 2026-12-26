import { type ISearchOptions, SearchAddon } from '@xterm/addon-search'
import type { Terminal } from '@xterm/xterm'
import { findColours } from './look'

export class Finding {
  shown = $state.raw<object | null>(null)
  query = $state('')
  found = $state({ count: 0, at: -1 })
  private readonly searching = new SearchAddon()
  constructor(private readonly term: Terminal) {
    term.loadAddon(this.searching)
    this.searching.onDidChangeResults(({ resultIndex, resultCount }) => {
      this.found = { count: resultCount, at: resultIndex }
    })
  }
  look(query: string) {
    this.query = query
    if (query) {
      this.searching.findNext(query, options(true))
      return
    }
    this.searching.clearDecorations()
    this.found = { count: 0, at: -1 }
  }
  step(by: number) {
    if (!this.query) return
    if (by < 0) this.searching.findPrevious(this.query, options(false))
    else this.searching.findNext(this.query, options(false))
  }
  close() {
    this.shown = null
    this.searching.clearDecorations()
    this.term.clearSelection()
    this.term.focus()
  }
}
function options(incremental: boolean): ISearchOptions {
  const { match, here } = findColours()
  return {
    incremental,
    decorations: {
      matchBackground: match,
      activeMatchBackground: here,
      matchOverviewRuler: match,
      activeMatchColorOverviewRuler: here,
    },
  }
}

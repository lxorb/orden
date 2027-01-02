import type { EditorState, EditorView } from '@orden/editor'
import { onceLoaded, pressLoaded } from '@orden/contracts'
import { revealPanel, workspace } from '../../workspace/src/api'

type Panel = typeof import('./panel.svelte')
let here: Panel | null = null
const panel = onceLoaded(async () => (here = await import('./panel.svelte')))
const inPanel = (act: (panel: Panel) => void) => (here ? act(here) : void pressLoaded(panel).then(act))
export const searchState = async () => (await pressLoaded(panel)).search
export const searched: (typeof import('./space'))['searched'] = async (...asked) =>
  (await import('./space')).searched(...asked)
const LONGEST = 200
function selectedWords(state: EditorState): string | null {
  const { from, to } = state.selection.main
  const words = state.sliceDoc(from, to).trim()
  return words && words.length <= LONGEST && !words.includes('\n') ? words : null
}
export function searchFrom(view: EditorView | undefined): void {
  const words = view?.hasFocus ? selectedWords(view.state) : null
  if (words) inPanel(({ search, asWritten }) => search.ask(asWritten(words)))
  revealPanel('search')
}
export function showSearch(text: string): void {
  workspace.showPanel('search')
  inPanel(({ search }) => search.ask(text))
}
export type Warming = (typeof import('./warm.svelte'))['warm']
export const searchWarmth = () => import('./warm.svelte').then((one) => one.warm)
export const loadSearchPanel = () => import('./SearchPanel.svelte')

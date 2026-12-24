import type { EditorView } from '@orden/editor'
import type { Tab } from '../../documents/src/api'
import { mountInTab } from '../../platform/src/api'
import NoteHead from './NoteHead.svelte'

export function mountHead(host: HTMLElement, tab: Tab, view?: EditorView): () => void {
  return mountInTab(NoteHead, host, { tab, view: view ?? null })
}

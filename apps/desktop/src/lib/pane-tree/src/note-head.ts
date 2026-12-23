import type { EditorView } from '@orden/editor'
import type { Tab } from '../../documents/src/api'
import { mountInTab } from '../../platform/src/api'
import NoteHead from './NoteHead.svelte'

export function mountHead(host: HTMLElement, view: EditorView | null, tab: Tab): () => void {
  return mountInTab(NoteHead, host, { tab, view })
}

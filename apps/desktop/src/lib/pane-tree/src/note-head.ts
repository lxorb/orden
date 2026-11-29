import { mount, unmount } from 'svelte'
import type { EditorView } from '@orden/editor'
import type { Tab } from '../../documents/src/api'
import NoteHead from './NoteHead.svelte'

export function mountHead(host: HTMLElement, view: EditorView | null, tab: Tab): () => void {
  const shown = mount(NoteHead, { target: host, props: { tab, view } })
  return () => void unmount(shown)
}

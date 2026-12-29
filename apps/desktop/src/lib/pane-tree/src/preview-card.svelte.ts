import type { Into } from '@orden/contracts'
import {
  createEditor,
  EditorView,
  flushTableEdits,
  letGo,
  modeEffects,
  noteIndexEffect,
  type PreviewNote,
} from '@orden/editor'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { pickedLink } from '../../link-format/src/api'
import { links, notePicture } from '../../link-index/src/api'
import { withPeople } from '../../mentions/src/api'
import { modes } from '../../modes/src/api'
import { canWriteWordsAt, trustsHtmlAt } from '../../sharing/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { insideSpace } from '../../platform/src/api'
import { followHref, workspace } from '../../workspace/src/api'

export async function mountPreview(host: HTMLElement, note: PreviewNote, from: Into): Promise<(() => void) | null> {
  const root = workspace.rootAround(from)
  if (root === null) return null
  const path = insideSpace(root, note.path)
  const index = () => withPeople(links.index(path), root)
  const glance = await workspace.glance(path)
  if (!glance) return null
  const { live } = glance.note
  const locked = note.readOnly || !canWriteWordsAt(path)
  const view = createEditor({
    parent: host,
    shared: live,
    selection: { anchor: caretFor({ ...note, text: live.text.toString() }) },
    notes: index(),
    writeLink: pickedLink,
    shortcuts: shortcuts.forEditor,
    trustedMarkup: trustsHtmlAt(path),
    place: path,
    openLink: followHref,
    resolveImage: (src: string, wikilink?: boolean) => notePicture(src, path, live.text.toString(), wikilink),
  })
  const settings = modes.settings
  view.dispatch({
    effects: modeEffects(locked ? { ...settings, readOnly: true, source: false } : settings),
  })
  scrollTo(view, note.at)
  const unfollow = $effect.root(() => {
    $effect(() => view.dispatch({ effects: noteIndexEffect(index()) }))
  })
  return () => {
    unfollow()
    flushTableEdits()
    letGo(view)
    view.destroy()
    glance.release()
  }
}
export function caretFor(note: Omit<PreviewNote, 'readOnly'>): number {
  const at = Math.min(Math.max(0, note.at), note.text.length)
  const matter = frontMatterBlock(note.text)
  return matter && at < matter.to ? Math.min(matter.to, note.text.length) : at
}
function scrollTo(view: EditorView, at: number) {
  if (at <= 0) return
  view.dispatch({ effects: EditorView.scrollIntoView(Math.min(at, view.state.doc.length), { y: 'start' }) })
}

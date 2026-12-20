import { createEditor, EditorView, modeEffects, type PreviewNote } from '@orden/editor'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { pickedLink } from '../../link-format/src/api'
import { links, notePicture } from '../../link-index/src/api'
import { modes } from '../../modes/src/api'
import { canWriteAt, trustsHtmlAt } from '../../sharing/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { afterQuiet, insideSpace } from '../../platform/src/api'
import { writing } from '../../parting/src/api'
import { followHref, workspace } from '../../workspace/src/api'

const SETTLES_AFTER = 900
export function mountPreview(host: HTMLElement, note: PreviewNote, from: string | null = null): (() => void) | null {
  const root = workspace.rootHolding(from)
  if (root === null) return null
  const path = insideSpace(root, note.path)
  const locked = note.readOnly || !canWriteAt(path)
  let said = note.text
  let base = note.text
  let typed = false
  const write = async () => {
    if (!typed || locked) return
    const before = base
    const after = said
    if (before === after || (await workspace.noteText(path)) === null) return
    base = after
    await workspace.writeNoteText(path, before, after)
  }
  const settling = afterQuiet(() => writing(write()), SETTLES_AFTER)
  const view = createEditor({
    parent: host,
    doc: note.text,
    selection: { anchor: caretFor(note) },
    onChange: (doc) => {
      said = doc.toString()
      typed = true
      settling()
    },
    notes: links.index(path),
    writeLink: pickedLink,
    shortcuts: shortcuts.forEditor,
    trustedMarkup: trustsHtmlAt(path),
    place: path,
    openLink: followHref,
    resolveImage: (src: string, wikilink?: boolean) => notePicture(src, path, said, wikilink),
  })
  const settings = modes.settings
  view.dispatch({
    effects: modeEffects(locked ? { ...settings, readOnly: true, source: false } : settings),
  })
  scrollTo(view, note.at)
  return () => {
    settling.cancel()
    void write()
    view.destroy()
  }
}
export function caretFor(note: Omit<PreviewNote, 'readOnly'>): number {
  const at = Math.min(Math.max(0, note.at), note.text.length)
  const matter = frontMatterBlock(note.text)
  return matter && at < matter.to ? Math.min(matter.to, note.text.length) : at
}
function scrollTo(view: EditorView, at: number) {
  if (at <= 0) return
  view.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'start' }) })
}

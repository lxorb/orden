import { type Extension, Facet } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { embedKind, encodeTarget, formatWikilink, isImageTarget } from '@orden/markdown/links'
import { given } from './given'
import type { DocView } from './shared'
import { fileLinkName, type NoteIndex, noteIndex, spacePathOf } from './wikilink/notes'
import { typedOver } from './shared'
import { aimAt, later } from './writing'

export type ImageSink = (file: File) => Promise<string | null>
export type Storing = (store: () => Promise<void>) => Promise<void>
export interface CarriedFiles {
  carries: (transfer: DataTransfer | null) => boolean
  read: (transfer: DataTransfer | null) => Promise<File[]> | null
}
export type ImageResolver = (src: string, wikilink?: boolean) => string
export const imageResolver = given<ImageResolver>((src) => src)
export interface ImageNotes {
  note: (address: string) => string | null
  heard: (listener: () => void) => () => void
}
export const imageNotes = given<ImageNotes | null>(null)
const isImage = (file: File): boolean => file.type.startsWith('image/') || isImageTarget(file.name)
const isKept = (file: File): boolean => isImage(file) || embedKind(file.name) !== null
function markdownFor(file: File, path: string, index: NoteIndex): string {
  if (isImage(file)) return `![](${encodeTarget(path)})`
  const target = fileLinkName(index, spacePathOf(index, path))
  const kept = path.slice(path.replace(/\\/g, '/').lastIndexOf('/') + 1)
  const alias = kept === file.name || !file.name.trim() ? null : file.name
  return formatWikilink({ target, heading: null, block: null, alias, embed: true })
}
export function wordsBesidePicture(html: string, text: string): boolean {
  if (!text.trim()) return false
  if (text.includes('\t')) return true
  const words = html
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/giu, '')
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/<(?:"[^"]*"|'[^']*'|[^>"'])*>/gu, '')
    .replace(/&nbsp;|&#160;/giu, ' ')
  return words.trim() !== ''
}
export async function receiveImages(view: DocView, files: readonly File[] | Promise<readonly File[]>, sink: ImageSink) {
  const land = later(view)
  const kept: { file: File; path: string }[] = []
  for (const file of (files instanceof Promise ? await files : files).filter(isKept)) {
    const path = await sink(file)
    if (path) kept.push({ file, path })
  }
  if (!kept.length) return
  land((state) => {
    const index = state.facet(noteIndex)
    return typedOver(
      state.selection.main,
      kept.map(({ file, path }) => markdownFor(file, path, index)).join('\n'),
      'input.paste',
    )
  })
}
const filesTaken = Facet.define<{ sink: ImageSink; carried: CarriedFiles | undefined; storing: Storing }>()
export function filesOver(event: DragEvent, view: EditorView): boolean {
  const [taken] = view.state.facet(filesTaken)
  const files = [...(event.dataTransfer?.items ?? [])]
  const takes =
    taken?.carried?.carries(event.dataTransfer) === true ||
    files.some((item) => item.kind === 'file' && item.type !== 'application/pdf')
  if (taken && takes && !view.state.readOnly) event.preventDefault()
  return false
}
export function takeFiles(view: EditorView, transfer: DataTransfer | null, aim: (() => void) | null): boolean {
  const [taken] = view.state.facet(filesTaken)
  if (!taken || !transfer || view.state.readOnly) return false
  const files = [...transfer.files]
  const reading = aim && !files.length ? (taken.carried?.read(transfer) ?? null) : null
  if (!reading && !files.some(isKept)) return false
  if (!aim && wordsBesidePicture(transfer.getData('text/html'), transfer.getData('text/plain'))) return false
  aim?.()
  void taken.storing(() => receiveImages(view, reading ?? files, taken.sink))
  return true
}
export const imageHandling = (
  sink: ImageSink,
  carried?: CarriedFiles,
  storing: Storing = (store) => store(),
): Extension => [
  filesTaken.of({ sink, carried, storing }),
  EditorView.domEventHandlers({
    paste: (event, view) => takeFiles(view, event.clipboardData, null),
    drop: (event, view) => takeFiles(view, event.dataTransfer, () => aimAt(view, event)),
    dragenter: filesOver,
    dragover: filesOver,
  }),
]

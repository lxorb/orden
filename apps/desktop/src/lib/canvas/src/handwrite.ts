import { todayOf } from '@orden/bases'
import { blankCanvas } from '@orden/markdown/canvas'
import { formatWikilink } from '@orden/markdown/links'
import { type EditorState, type EditorView, later, typedOver } from '@orden/editor'
import { views } from '../../panes/src/api'
import { unawaited } from '@orden/contracts'
import { folderOf, isMarkdownPath, joinPath, nameOf, spaceRelative } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { storeBeside, workspace } from '../../workspace/src/api'
import { tools } from './tools.svelte'

const two = (value: number) => String(value).padStart(2, '0')
export function handwritingName(at: Date): string {
  const milli = String(at.getMilliseconds()).padStart(3, '0')
  const clock = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}${milli}`
  return `handwriting-${todayOf(at)}-${clock}.canvas`
}
export async function keptHandwriting(notePath: string, at: Date): Promise<string | null> {
  const bytes = new TextEncoder().encode(blankCanvas())
  const written = await storeBeside(bytes.slice().buffer, notePath, handwritingName(at))
  if (written) unawaited(workspace.loadTree())
  return written
}
export const placedAtCaret = (view: EditorView, text: string, land = later(view)) =>
  land((state) => ownParagraph(state, text))
function ownParagraph({ doc, selection }: EditorState, text: string) {
  const range = selection.main
  const line = doc.lineAt(range.from)
  const above = line.number > 1 ? doc.line(line.number - 1).text : ''
  const before = doc.sliceString(line.from, range.from).trim() ? '\n\n' : above.trim() ? '\n' : ''
  const end = doc.lineAt(range.to)
  const below = end.number < doc.lines ? doc.line(end.number + 1).text : null
  const roomBelow = !doc.sliceString(range.to, end.to).trim() && below !== null && !below.trim()
  const insert = `${before}${text}${roomBelow ? '\n' : '\n\n'}`
  return {
    ...typedOver({ selection }, insert),
    selection: { anchor: range.from + insert.length + (roomBelow ? end.to - range.to + 1 : 0) },
  }
}
export async function handwrite(): Promise<void> {
  const tab = workspace.active
  if (tab?.kind !== 'note') return
  const view = views.of(tab.paneId)
  if (!view || view.state.readOnly) return
  const land = later(view)
  const path = await workspace.savedFirst(tab)
  if (!path || !isMarkdownPath(path) || !canWriteAt(path)) return
  const written = await keptHandwriting(path, new Date())
  if (!written) return
  placedAtCaret(
    view,
    formatWikilink({
      target: nameOf(written),
      heading: null,
      block: null,
      alias: null,
      embed: true,
    }),
    land,
  )
  const root = workspace.rootHolding(path)
  const inSpace = root === null ? null : spaceRelative(root, path, written)
  tools.choose('draw')
  await workspace.openCanvas(root !== null && inSpace ? joinPath(root, inSpace) : joinPath(folderOf(path), written))
}

import { copyText } from '../../ui-controls/src/api'
import { headingAt, lineOf, scanHeadings } from '../../documents/src/api'
import { relativeTo, spaceHolding } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

const spaceOf = (path?: string | null) => (path ? spaceHolding(workspace.spaces, path) : null)
export const hasLink = () => spaceOf(workspace.active?.path) !== null
export async function copyNoteLink(): Promise<void> {
  const note = workspace.active
  const space = spaceOf(note?.path)
  if (!note?.path || !space) return
  const said = new URLSearchParams({ space: space.name, path: relativeTo(space.root, note.path) })
  const headings = scanHeadings(note.doc)
  const heading = headings[headingAt(headings, lineOf(note.doc, note.cursor ?? 0))]
  if (heading) said.set('heading', heading.text)
  await copyText(`orden://open?${said.toString()}`)
}

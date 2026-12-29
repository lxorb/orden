import { viewport } from '../../ui-kit/src/api'
import { spaceHolding, within } from '../../platform/src/api'
import { firstVisiting, workspace } from '../../workspace/src/api'

export async function arrive(path: string, open = true) {
  const { firstVisit } = await firstVisiting()
  if (firstVisit.fresh) firstVisit.answered()
  const space = spaceHolding(workspace.spaces, path)
  if (space && workspace.activeSpaceId !== space.id) await workspace.showSpace(space.id)
  const note = open ? firstNote(path) : null
  if (note) await workspace.openEntry(note, { activate: true })
  if (!viewport.drawer) workspace.showPanel('tree')
}
const WELCOME = /^(readme|home|index|start|start here|welcome)\.md$/i
function firstNote(folder: string): string | null {
  const files = workspace.files.filter((one) => within(folder, one.path))
  const notes = workspace.notes
    .map((one) => ({ path: one.path, inside: within(folder, one.path) ?? '' }))
    .filter((one) => one.inside)
  const top = notes.filter((one) => !/[\\/]/.test(one.inside) && !one.inside.startsWith('.'))
  const pick = top.find((one) => WELCOME.test(one.inside)) ?? top[0] ?? notes[0]
  return pick?.path ?? files[0]?.path ?? null
}

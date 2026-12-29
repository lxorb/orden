import { joinPath } from '../../platform/src/api'
import { type Space, workspace } from '../../workspace/src/api'
import { arrived, UNWRITABLE, writeable, written } from './apply'
import type { Arriving } from './run.svelte'
import type { SpacePlan } from './sidebar-plan'

export async function landSpaces(
  spaces: readonly SpacePlan[],
  lost: readonly string[],
  none: string,
  told: Arriving,
): Promise<Space> {
  if (!spaces.length) throw new Error(none)
  const made: Space[] = []
  for (const plan of spaces) {
    const space = await workspace.addSpace(plan.name)
    if (space) {
      made.push(space)
      await fill(space, plan, told)
    } else told.failed.push({ path: plan.name, why: UNWRITABLE })
  }
  const [first] = made
  if (!first) throw new Error(UNWRITABLE)
  told.lost.push(...lost)
  return first
}
async function fill(space: Space, plan: SpacePlan, told: Arriving) {
  const { root } = space
  const named = writeable(root)
  const files = plan.files.map((file) => ({ ...file, path: named(file.path) }))
  const landed = await written(files, root, { onFailed: (trouble) => void told.failed.push(trouble) })
  const here = new Set(landed.map((one) => one.path))
  told.landed.push(...here)
  await arrived(
    landed.map((one) => joinPath(root, one.path)),
    'file',
  )
  const at = (folder: string) => (folder ? joinPath(root, named(folder)) : root)
  for (const [folder, names] of Object.entries(plan.order)) workspace.arranged.set(at(folder), names.map(named))
  workspace.sorting.settle(root)
  if (plan.icon) workspace.setIcon(space.id, plan.icon, plan.tint)
  for (const [folder, icon] of Object.entries(plan.folderIcons)) workspace.setFolderIcon(at(folder), icon)
  const marks = plan.bookmarks.map(named).filter((path) => here.has(path))
  if (marks.length) workspace.bookmarks.toggleAll(marks.map((path) => ({ kind: 'note' as const, path, text: '' })))
}

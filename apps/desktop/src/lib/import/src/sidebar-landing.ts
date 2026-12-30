import { joinPath } from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'
import { type Space, workspace } from '../../workspace/src/api'
import { importSpace, type Named, UNWRITABLE } from './apply'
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
  let why = UNWRITABLE
  for (const plan of spaces) {
    const placed = (named: Named) => plan.files.map((file) => ({ ...file, path: named(file.path) }))
    try {
      const came = await importSpace(placed, plan.name, { onFailed: (trouble) => void told.failed.push(trouble) })
      if (!came) continue
      made.push(came.space)
      const here = new Set(came.landed.map((one) => one.path))
      told.landed.push(...here)
      dress(came.space, plan, came.named, here)
    } catch (error) {
      why = message(error, UNWRITABLE)
      told.failed.push({ path: plan.name, why })
    }
  }
  const [first] = made
  if (!first) throw new Error(why)
  told.lost.push(...lost)
  return first
}
function dress({ id, root }: Space, plan: SpacePlan, named: Named, here: ReadonlySet<string>) {
  const at = (folder: string) => (folder ? joinPath(root, named(folder)) : root)
  for (const [folder, names] of Object.entries(plan.order)) workspace.arranged.set(at(folder), names.map(named))
  workspace.sorting.settle(root)
  if (plan.icon) workspace.setIcon(id, plan.icon, plan.tint)
  for (const [folder, icon] of Object.entries(plan.folderIcons)) workspace.setFolderIcon(at(folder), icon)
  const marks = plan.bookmarks.map(named).filter((path) => here.has(path))
  if (marks.length) workspace.bookmarks.toggleAll(marks.map((path) => ({ kind: 'note' as const, path, text: '' })))
}

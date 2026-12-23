import { folderOf, relativeTo, joinPath, safeName, withinSpace, readText } from '../../platform/src/api'
import { readShortcut } from '@orden/scan/shortcut'
import { type Space, workspace } from '../../workspace/src/api'
import { applyImport, UNWRITABLE } from './apply'
import { nameKey } from './names'
import type { Planned } from './plan'
import type { Arriving } from './run.svelte'
import type { SpacePlan } from './sidebar-plan'

export async function landSpaces(
  spaces: readonly SpacePlan[],
  lost: readonly string[],
  none: string,
  told: Arriving,
): Promise<Space> {
  const landed: Space[] = []
  for (const plan of spaces) {
    const space = await landSpace(plan, told)
    if (space) landed.push(space)
  }
  const [first] = landed
  if (!first) throw new Error(told.failed.length ? UNWRITABLE : none)
  told.lost.push(...lost)
  return first
}
async function landSpace(plan: SpacePlan, told: Arriving): Promise<Space | null> {
  const held = workspace.spaces.find((one) => nameKey(safeName(one.name) ?? '') === nameKey(safeName(plan.name) ?? ''))
  const { canWriteAt } = await import('../../sharing/src/api')
  if (held && !canWriteAt(held.root)) {
    told.failed.push({ path: plan.name, why: UNWRITABLE })
    return null
  }
  const space = held ?? (await workspace.addSpace(plan.name))
  if (!space) throw new Error(UNWRITABLE)
  if (!held) told.made.push(space)
  if (workspace.activeSpaceId !== space.id) await workspace.selectSpace(space.id)
  const root = space.root
  const files = held ? await unseen(root, plan.files) : plan.files
  const into = { root, folder: '' }
  const landed = files.length
    ? await applyImport({ files }, into, {
        onStart: (mine) => void told.mine.push(mine),
        onLanded: (one) => void told.landed.push(one),
        onFailed: (trouble) => void told.failed.push(trouble),
      })
    : []
  const went = new Map(landed.map((one) => [one.from, relativeTo(root, one.path)]))
  const at = (folder: string) => (folder ? joinPath(root, folder) : root)
  if (!held) {
    for (const [folder, names] of Object.entries(plan.order)) {
      const inside = (name: string) => (folder ? `${folder}/${name}` : name)
      const named = names.map((name) => went.get(inside(name))?.split('/').pop() ?? name)
      workspace.arranged.set(at(folder), named)
    }
    workspace.sorting.settle(root)
    if (plan.icon) workspace.setIcon(space.id, plan.icon, plan.tint)
  }
  for (const [folder, icon] of Object.entries(plan.folderIcons)) {
    if (!workspace.folderIcons.iconOf(at(folder))) workspace.setFolderIcon(at(folder), icon)
  }
  const marks = plan.bookmarks
    .filter((path) => went.has(path) || !files.some((one) => one.path === path))
    .map((path) => ({ kind: 'note' as const, path: went.get(path) ?? path, text: '' }))
    .filter((mark) => !workspace.bookmarks.has(mark))
  if (marks.length) workspace.bookmarks.toggleAll(marks)
  return space
}
async function unseen(root: string, files: readonly Planned[]): Promise<Planned[]> {
  const there = await Promise.all(files.map((file) => readText(joinPath(root, file.path))))
  const beside = await pagesBeside(root, files)
  return files.filter((file, at) => {
    if (file.kind !== 'note') return true
    const mine = readShortcut(file.text)
    const pages = beside.get(nameKey(folderOf(file.path)))
    if (mine && pages && (pages.has(mine.url) || (mine.home && pages.has(mine.home)))) return false
    const held = there[at]
    if (held === null || held === undefined) return true
    if (!file.text) return false
    const theirs = readShortcut(held)
    if (!theirs || !mine) return true
    const kept = new Set([theirs.url, theirs.home].filter(Boolean))
    return !kept.has(mine.url) && !(mine.home && kept.has(mine.home))
  })
}
async function pagesBeside(root: string, files: readonly Planned[]): Promise<Map<string, Set<string>>> {
  const folders = new Set(files.filter((file) => SHORTCUT.test(file.path)).map((file) => nameKey(folderOf(file.path))))
  const held = workspace.files
    .map((entry) => withinSpace(root, entry.path))
    .filter((path): path is string => !!path && SHORTCUT.test(path))
    .filter((path) => folders.has(nameKey(folderOf(path))))
  const read = await Promise.all(held.map((path) => readText(joinPath(root, path))))
  const pages = new Map<string, Set<string>>()
  held.forEach((path, at) => {
    const shortcut = readShortcut(read[at])
    if (!shortcut) return
    const folder = nameKey(folderOf(path))
    const seen = pages.get(folder) ?? new Set<string>()
    for (const page of [shortcut.url, shortcut.home]) if (page) seen.add(page)
    pages.set(folder, seen)
  })
  return pages
}
const SHORTCUT = /\.url$/i

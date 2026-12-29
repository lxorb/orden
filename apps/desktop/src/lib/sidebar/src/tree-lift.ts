import type { Entry } from '@orden/contracts'
import { tick } from 'svelte'
import { dropTarget, entryAt, landsIn, placedBeside, shownNames, stepped, targetFor, trimmed } from '../../tree/src/api'
import { dur, folderOf, nameOf } from '../../platform/src/api'
import { droppedOnSpace, leftSpaces, overSpaces } from '../../tab-strip/src/late'
import { type Dropped, type Place, placeAt, workspace } from '../../workspace/src/api'

type Band = 'before' | 'on' | 'after'
const EDGE = 0.25
const ARRIVING = 180
const DWELL = 400
export { followTreeDrag } from '../../tab-strip/src/late'
export interface Held {
  rows: () => Iterable<HTMLElement>
  entryFor: (path: string) => Entry | null
  edge: (at: number | null) => void
  box: () => HTMLElement | null
}
function bandOf(along: number): Band {
  if (along < EDGE) return 'before'
  return along > 1 - EDGE ? 'after' : 'on'
}
export function aimFor(path: string, isFolder: boolean, along: number, opened: boolean): string {
  const band = bandOf(along)
  return band === 'before' || (band === 'after' && !opened) ? folderOf(path) : targetFor(path, isFolder)
}
export async function arrive(held: Held, was: ReadonlySet<string>): Promise<void> {
  if (dur(ARRIVING) === 0) return
  await tick()
  for (const row of held.rows()) {
    if (was.has(row.dataset.path ?? '')) continue
    row.animate(
      [
        { opacity: 0, transform: 'translateX(-6px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: dur(ARRIVING), easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' },
    )
  }
}
function childrenIn(folder: string): readonly Entry[] {
  const tree = workspace.shownTree
  if (!tree) return []
  if (tree.path === folder) return tree.children
  return entryAt(tree, folder)?.children ?? []
}
function canArrange(moving: readonly string[], target: string): boolean {
  if (!moving.length || moving.includes(target)) return false
  const folder = folderOf(target)
  return moving.every((path) => folderOf(path) === folder)
}
function showArrange(moving: readonly string[], target: string, after: boolean): boolean {
  if (!canArrange(moving, target)) return false
  const folder = folderOf(target)
  const children = childrenIn(folder)
  const names = placedBeside(
    children,
    workspace.arranged.savedList(folder),
    moving.map((path) => nameOf(path)),
    nameOf(target),
    after,
  )
  workspace.arranged.show(folder, names)
  return true
}
export function moveInOrder(path: string, by: number): boolean {
  const entry = workspace.entryAt(path)
  if (!entry) return false
  const folder = folderOf(path)
  const children = childrenIn(folder)
  const displayed = shownNames(children, workspace.arranged.savedList(folder))
  const moved = stepped(displayed, entry.name, by)
  if (!moved) return false
  workspace.arranged.set(folder, trimmed(children, moved))
  return true
}
let dwelling: ReturnType<typeof setTimeout> | null = null
let dwellOn: string | null = null
function besideOf(rows: readonly string[], along: number, entry: Entry): boolean {
  if (!rows.length) return false
  if (workspace.arranged.dragging && rows.includes(entry.path)) return true
  const band = bandOf(along)
  return band !== 'on' && showArrange(rows, entry.path, band === 'after')
}
export interface Over {
  how: 'move' | 'copy'
  paths: readonly string[]
  rows: readonly string[]
}
export function aimAt(held: Held, { row }: Place, over: Over): boolean {
  const entry = row && held.entryFor(row.path)
  if (!entry) return false
  if (besideOf(over.rows, row.along, entry)) {
    aimNowhere()
    return true
  }
  const into = aimFor(entry.path, entry.is_dir, row.along, entry.is_dir && workspace.device.isExpanded(entry.path))
  if (over.paths.includes(entry.path) || (over.paths.length && !landsIn(over.paths, into, over.how))) return false
  workspace.arranged.unshow()
  dropTarget.over(into)
  dwellOver(entry.path, entry.is_dir)
  return true
}
export function aimNowhere(): void {
  dropTarget.clear()
  dwellOver(null, false)
}
function dwellOver(path: string | null, folder: boolean): void {
  if (path === dwellOn) return
  dwellOn = path
  if (dwelling !== null) clearTimeout(dwelling)
  dwelling = null
  if (path === null || !folder || workspace.device.isExpanded(path)) return
  dwelling = setTimeout(() => {
    dwelling = null
    if (dwellOn === path) workspace.device.expand(path)
  }, DWELL)
}
export function letGo(): void {
  leftSpaces()
  aimNowhere()
  workspace.arranged.unshow()
}
export function liftedOver(held: Held, point: { x: number; y: number }, over: Over): void {
  if (overSpaces({ paths: over.rows }, point)) {
    workspace.arranged.unshow()
    aimNowhere()
    return
  }
  const box = held.box()
  if (box) held.edge(point.y - box.getBoundingClientRect().top)
  if (!aimAt(held, placeAt(point), over)) aimNowhere()
}
export function landed(held: Held, place: Dropped, over: Over, put: (folder: string) => void): void {
  if (droppedOnSpace({ paths: over.rows }, place)) return
  const lands = aimAt(held, place, over)
  const folder = dropTarget.folder
  aimNowhere()
  if (workspace.arranged.dragging) workspace.arranged.drop()
  else if (lands && folder !== null) put(folder)
}

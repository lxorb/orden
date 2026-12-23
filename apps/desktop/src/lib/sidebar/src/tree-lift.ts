import { untilLoaded } from '@orden/contracts'
import type { Entry } from '@orden/contracts'
import { tick } from 'svelte'
import { dropTarget, entryAt, landsIn, shownNames, targetFor } from '../../tree/src/api'
import { dur, folderOf, nameOf } from '../../platform/src/api'
import { spaceDropping } from '../../tab-strip/src/api'
import { placedBeside, stepped, trimmed } from './tree-arranging'
import { workspace } from '../../workspace/src/api'

type Band = 'before' | 'on' | 'after'
const EDGE = 0.25
const ARRIVING = 180
const DWELL = 400
let drop: Awaited<ReturnType<typeof spaceDropping>> | null = null
void untilLoaded(spaceDropping).then((one) => (drop = one))
export interface Held {
  rows: () => Iterable<HTMLElement>
  entryFor: (path: string) => Entry | null
  carrying: () => readonly string[]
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
function alongIn(row: Element, y: number): number {
  const box = row.getBoundingClientRect()
  return box.height ? (y - box.top) / box.height : 0.5
}
export const aimed = (row: Element, y: number, entry: Entry): string =>
  aimFor(entry.path, entry.is_dir, alongIn(row, y), entry.is_dir && workspace.isExpanded(entry.path))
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
function besideOf(held: Held, row: HTMLElement, y: number, entry: Entry): boolean {
  const carrying = held.carrying()
  if (!carrying.length) return false
  if (workspace.arranged.dragging && carrying.includes(entry.path)) return true
  const band = bandOf(alongIn(row, y))
  return band !== 'on' && showArrange(carrying, entry.path, band === 'after')
}
export interface Over {
  how: 'move' | 'copy'
  paths: readonly string[]
  ordering: boolean
}
export function aimOver(held: Held, row: HTMLElement, y: number, entry: Entry, over: Over): boolean {
  if (over.ordering && besideOf(held, row, y, entry)) {
    aimNowhere()
    return true
  }
  const into = aimed(row, y, entry)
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
  if (path === null || !folder || workspace.isExpanded(path)) return
  dwelling = setTimeout(() => {
    dwelling = null
    if (dwellOn === path) workspace.device.expand(path)
  }, DWELL)
}
export function letGo(): void {
  drop?.leftSpaces()
  aimNowhere()
  workspace.arranged.unshow()
}
export function liftedOver(held: Held, x: number, y: number, under: Element | null): void {
  const paths = held.carrying()
  if (drop?.overSpaces({ paths }, { x, y })) {
    workspace.arranged.unshow()
    aimNowhere()
    return
  }
  const box = held.box()
  if (box) held.edge(y - box.getBoundingClientRect().top)
  const row = under?.closest<HTMLElement>('.row[data-path]')
  const entry = held.entryFor(row?.dataset.path ?? '')
  if (!row || !entry || !aimOver(held, row, y, entry, { how: 'move', paths, ordering: true })) aimNowhere()
}
export function liftLanded(held: Held): void {
  const landed = workspace.arranged.dragging
  const folder = dropTarget.folder
  const paths = [...held.carrying()]
  if (landed) workspace.arranged.drop()
  const onSpace = !landed && (drop?.droppedOnSpace({ paths }) ?? false)
  if (!landed && !onSpace && folder && paths.length) void workspace.moveMany(paths, folder)
}

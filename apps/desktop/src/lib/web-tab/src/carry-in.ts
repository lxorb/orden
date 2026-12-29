import { protection } from '../../protect/src/api'
import { isWebTarget } from '@orden/markdown/links'
import { readWebFile } from '@orden/scan/shortcut'
import type { CarryIdIn } from '../../crate/src/api'
import { isExplorerDrag, isTreeDrag, systemDrag } from '../../ui-kit/src/api'
import { invoke, isDesktop, readText } from '../../platform/src/api'
import { diskPathOf } from '../../web-backend/src/api'
import { landingOver, workspace } from '../../workspace/src/api'

export interface Carrying {
  files: string[]
  addresses: string[]
}
export interface Looking {
  isFolder: (path: string) => boolean
  locked: (path: string) => boolean
  read: (path: string) => Promise<string | null>
}
export async function carryingOf(paths: readonly string[], look: Looking): Promise<Carrying> {
  const files: string[] = []
  const addresses: string[] = []
  for (const path of paths) {
    if (look.isFolder(path) || look.locked(path)) continue
    if (!isWebTarget(path)) {
      files.push(path)
      continue
    }
    const url = readWebFile(path, await look.read(path))?.url
    if (url) addresses.push(url)
  }
  return { files, addresses }
}
const looking: Looking = {
  isFolder: (path) => workspace.entryAt(path)?.is_dir ?? false,
  locked: (path) => protection.locked(path),
  read: (path) => readText(path),
}
let line: Promise<unknown> = Promise.resolve()
let carrying: { rows: number | null } | null = null
let waiting: { drag: CarryIdIn; tab: string; x: number; y: number } | null = null
let overOn: { drag: CarryIdIn; tab: string } | null = null
function next(step: () => Promise<unknown>): void {
  line = line.then(step).catch(() => undefined)
}
export function carryToPages(paths: readonly string[], look: Looking = looking): void {
  if (!isDesktop) return
  carriedToPages()
  const mine: typeof carrying = { rows: null }
  carrying = mine
  next(async () => {
    const { files, addresses } = await carryingOf(paths, look)
    if (!files.length && !addresses.length) return
    mine.rows = await invoke('page_carry', { files: await Promise.all(files.map(diskPathOf)), addresses })
  })
}
export function carriedToPages(): void {
  const mine = carrying
  if (!mine) return
  carrying = null
  waiting = null
  overOn = null
  next(async () => {
    if (mine.rows !== null) await invoke('page_carry_end', { rows: mine.rows })
  })
}
function tell(drag: CarryIdIn, tab: string, phase: 'over' | 'leave' | 'drop', x: number, y: number): void {
  overOn = phase === 'over' ? { drag, tab } : null
  if (phase === 'over') {
    const queued = waiting !== null
    waiting = { drag, tab, x, y }
    if (queued) return
    next(async () => {
      const at = waiting
      waiting = null
      if (at) await invoke('page_carry_over', { ...at, phase })
    })
    return
  }
  waiting = null
  next(() => invoke('page_carry_over', { drag, tab, phase, x, y }))
}
function inMiddle(hole: HTMLElement, event: DragEvent): boolean {
  return (landingOver(hole, event, null)?.zone ?? 'middle') === 'middle'
}
function pointOf(hole: HTMLElement, event: DragEvent, zoom: number) {
  const box = hole.getBoundingClientRect()
  const by = zoom > 0 ? zoom : 1
  return { x: (event.clientX - box.left) / by, y: (event.clientY - box.top) / by }
}
function rows(event: DragEvent): boolean {
  return isDesktop && (isTreeDrag(event.dataTransfer) || isExplorerDrag(event.dataTransfer))
}
function dragOf(event: DragEvent): CarryIdIn | null {
  const system = systemDrag.of(event.dataTransfer)
  if (system !== null) return { system }
  const rows = carrying?.rows ?? null
  return rows === null ? null : { rows }
}
export function overPage(tab: string, hole: HTMLElement, event: DragEvent, zoom: number): void {
  if (!rows(event)) return
  const drag = dragOf(event)
  if (!drag || !inMiddle(hole, event)) {
    leftPage(tab)
    return
  }
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  const at = pointOf(hole, event, zoom)
  tell(drag, tab, 'over', at.x, at.y)
}
export function leftPage(tab: string): void {
  if (overOn?.tab === tab) tell(overOn.drag, tab, 'leave', 0, 0)
}
export function droppedOnPage(tab: string, hole: HTMLElement, event: DragEvent, zoom: number): void {
  const drag = rows(event) ? dragOf(event) : null
  if (!drag || !inMiddle(hole, event)) return
  event.preventDefault()
  const at = pointOf(hole, event, zoom)
  tell(drag, tab, 'drop', at.x, at.y)
}

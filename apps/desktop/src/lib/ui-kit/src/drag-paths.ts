import type { Bookmark } from '@orden/contracts'
import type { CarriedFiles } from '@orden/editor'
import type { Action } from 'svelte/action'
import { hear } from './hear'
import type { Platform } from './keys'
import type { Followed } from './list-keys'

const ONE = 'text/orden-path'
const MANY = 'text/orden-paths'
const TAB = 'text/orden-tab'
const EXPLORER = 'text/orden-explorer'
const HERE = `text/orden-from-${crypto.randomUUID()}`
let carrying: readonly string[] = []
let holding: { type: string; what: unknown } | null = null
const has = (transfer: DataTransfer | null, type: string): boolean => !!transfer?.types.includes(type)
interface OwnDrag<T> {
  carry(transfer: DataTransfer | null, what: T, words?: string): void
  is(transfer: DataTransfer | null): boolean
  now(): T | null
  of(transfer: DataTransfer | null): T | null
}
function ownDrag<T>(name: string): OwnDrag<T> {
  const type = `text/orden-${name}`
  const is = (transfer: DataTransfer | null) => has(transfer, type) && has(transfer, HERE)
  const now = () => (holding?.type === type ? (holding.what as T) : null)
  return {
    carry(transfer, what, words) {
      if (!transfer) return
      transfer.setData(type, '')
      transfer.setData(HERE, type)
      if (words !== undefined) transfer.setData('text/plain', words)
      transfer.effectAllowed = words === undefined ? 'move' : 'copyMove'
      holding = { type, what }
    },
    is,
    now,
    of: (transfer) => (is(transfer) ? now() : null),
  }
}
export const bookmarkDrag = ownDrag<{ mark: Bookmark; tile: boolean }>('bookmark')
export const sectionDrag = ownDrag<Followed>('section')
export const pageDrag = ownDrag<{ note: string; page: string }>('page')
export const chatDrag = ownDrag<{ id: string; title: string }>('ai-chat')
export const todoDrag = ownDrag<string>('todo')
export const columnDrag = ownDrag<string>('todo-column')
export const systemDrag = ownDrag<number>('system')
export function carry(transfer: DataTransfer | null, paths: string[]) {
  const [first] = paths
  if (!transfer || !first) return
  transfer.setData(ONE, first)
  transfer.setData(MANY, JSON.stringify(paths))
  transfer.effectAllowed = 'copyMove'
  carrying = paths
}
export function carried(): readonly string[] {
  return carrying
}
export function carriedNothing() {
  carrying = []
  holding = null
}
export function carryFromExplorer(transfer: DataTransfer, paths: string[], inSpaces: boolean) {
  transfer.setData(EXPLORER, JSON.stringify(paths))
  transfer.setData('text/plain', paths.join('\n'))
  if (inSpaces) carry(transfer, paths)
  transfer.effectAllowed = 'copyMove'
  carrying = paths
}
export function carryOutside(transfer: DataTransfer, paths: readonly string[]) {
  transfer.setData(EXPLORER, JSON.stringify(paths))
  transfer.effectAllowed = 'copy'
  carrying = [...paths]
}
export function carryFromSystem(transfer: DataTransfer, paths: readonly string[], drag: number) {
  systemDrag.carry(transfer, drag)
  carryOutside(transfer, paths)
}
export function isExplorerDrag(transfer: DataTransfer | null): boolean {
  return has(transfer, EXPLORER)
}
export function explorerDragged(transfer: DataTransfer | null): string[] {
  return pathsIn(transfer, EXPLORER) ?? [...carrying]
}
export function isTreeDrag(transfer: DataTransfer | null): boolean {
  return has(transfer, ONE)
}
export function mayCarryAddress(types: readonly string[]): boolean {
  if (types.includes('Files') || types.some((one) => one.startsWith('text/orden-'))) return false
  return types.includes('text/uri-list') || types.includes('text/plain')
}
export function outsideRows(transfer: DataTransfer | null): readonly string[] {
  if (!isExplorerDrag(transfer) || isTreeDrag(transfer)) return []
  const rows = explorerDragged(transfer)
  return rows.length ? rows : carrying
}
export function carriesFiles(transfer: DataTransfer | null): boolean {
  return has(transfer, 'Files') || outsideRows(transfer).length > 0
}
export const carriedFiles: CarriedFiles = {
  carries: (transfer) => outsideRows(transfer).length > 0,
  read(transfer) {
    const rows = outsideRows(transfer)
    if (!rows.length) return null
    return import('./outside-drops').then(({ filesAt }) => filesAt(rows))
  },
}
export function filesCarried(transfer: DataTransfer | null): Promise<readonly File[]> | null {
  const files = [...(transfer?.files ?? [])]
  return files.length ? Promise.resolve(files) : carriedFiles.read(transfer)
}
export const carriedIntoNotes: CarriedFiles = {
  carries: (transfer) => outsideRows(transfer).some((one) => !/\.pdf$/i.test(one)),
  read: (transfer) => (carriedIntoNotes.carries(transfer) ? carriedFiles.read(transfer) : null),
}
export function isFileDrop(transfer: DataTransfer | null): boolean {
  return has(transfer, 'Files') && !isTreeDrag(transfer)
}
export function isLinkDrop(transfer: DataTransfer | null): boolean {
  const types = transfer?.types ?? []
  return types.includes('text/uri-list') && mayCarryAddress(types) && !isTreeDrag(transfer)
}
export interface CaughtFiles {
  entries: FileSystemEntry[]
  loose: File[]
}
export function caughtFiles(transfer: DataTransfer): CaughtFiles {
  const entries = [...transfer.items].flatMap((one) => (one.kind === 'file' ? one.webkitGetAsEntry() : null) ?? [])
  return { entries, loose: [...transfer.files] }
}
export function landing(
  { dataTransfer, ctrlKey, altKey }: Pick<DragEvent, 'dataTransfer' | 'ctrlKey' | 'altKey'>,
  platform: Platform,
): 'move' | 'copy' | null {
  if (isFileDrop(dataTransfer) || isLinkDrop(dataTransfer)) return 'copy'
  if (isTreeDrag(dataTransfer)) return (platform === 'mac' ? altKey : ctrlKey) ? 'copy' : 'move'
  if (isExplorerDrag(dataTransfer)) return 'copy'
  return bookmarkDrag.of(dataTransfer)?.tile ? 'move' : null
}
export function carriedRows(transfer: DataTransfer | null): readonly string[] {
  if (!isTreeDrag(transfer)) return []
  const rows = dragged(transfer)
  return rows.length ? rows : carrying
}
export function dragged(transfer: DataTransfer | null): string[] {
  const many = pathsIn(transfer, MANY)
  if (many?.length) return many
  const one = transfer?.getData(ONE)
  return one ? [one] : []
}
export function carryTab(transfer: DataTransfer, id: string) {
  transfer.setData(TAB, id)
}
export function draggedTab(transfer: DataTransfer | null): string | undefined {
  return transfer?.getData(TAB)
}
function pathsIn(transfer: DataTransfer | null, type: string): string[] | null {
  const said = transfer?.getData(type)
  if (!said) return []
  try {
    const paths: unknown = JSON.parse(said)
    return Array.isArray(paths) && paths.every((one) => typeof one === 'string') ? paths : null
  } catch {
    return null
  }
}
type Over = (event: DragEvent) => unknown
export function listenOver(target: EventTarget, over: Over, options?: boolean | AddEventListenerOptions): () => void {
  return hear(target, { dragenter: over, dragover: over }, options)
}
type OverNode = (event: DragEvent & { currentTarget: HTMLElement }) => unknown
export const dropOver: Action<HTMLElement, OverNode> = (node, over) => {
  let current = over
  const stop = listenOver(node, (event) => current(event as DragEvent & { currentTarget: HTMLElement }))
  return {
    update(next: OverNode) {
      current = next
    },
    destroy: stop,
  }
}

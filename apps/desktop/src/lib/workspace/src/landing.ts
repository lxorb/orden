import type { Bookmark } from '@orden/contracts'
import { type Landing, paneAround, zoneAt } from '../../panes/src/api'
import { samePath } from '../../platform/src/api'
import { workspace } from './workspace.svelte'

interface Point {
  readonly x: number
  readonly y: number
}
export function landingOver(
  node: Element | null | undefined,
  { clientX, clientY }: { clientX: number; clientY: number },
  tabId: string | null,
): Extract<Landing, { kind: 'pane' }> | null {
  const pane = paneAround(node)
  if (!pane) return null
  const { id, box } = pane
  const zone = zoneAt(box.getBoundingClientRect(), clientX, clientY, (side) => workspace.canLand(side, id, tabId))
  return { kind: 'pane', paneId: id, zone }
}
interface Box {
  left: number
  right: number
  top: number
  bottom: number
}
function nearestTile(boxes: readonly Box[], x: number, y: number): number {
  let best = -1
  let nearest = { down: Infinity, across: Infinity }
  for (const [at, box] of boxes.entries()) {
    const down = Math.max(box.top - y, 0, y - box.bottom)
    const across = Math.max(box.left - x, 0, x - box.right)
    if (down < nearest.down || (down === nearest.down && across < nearest.across)) {
      nearest = { down, across }
      best = at
    }
  }
  return best
}
export interface Kept {
  readonly beside: Bookmark | null
  readonly after: boolean
  readonly inGrid: boolean
}
export interface Place {
  readonly root: string | undefined
  readonly row: { readonly path: string; readonly folder: boolean; readonly along: number } | null
  readonly rest: boolean
  readonly space: string | null
  readonly chat: string | null
  readonly kept: Kept | null
}
declare const letGo: unique symbol
export type Dropped = Place & { readonly [letGo]: true }
function keptAt(under: Element, { x, y }: Point): Kept | null {
  const markOf = (one: HTMLElement | undefined) => workspace.bookmarks.list[Number(one?.dataset.at)] ?? null
  const row = under.closest<HTMLElement>('.list [data-at]')
  if (row) return { beside: markOf(row), after: false, inGrid: false }
  const grid = under.closest('[data-bookmark-drop]')
  if (!grid) return null
  const tiles = [...grid.querySelectorAll<HTMLElement>('[data-at]')]
  const boxes = tiles.map((one) => one.getBoundingClientRect())
  const at = nearestTile(boxes, x, y)
  const box = boxes[at]
  return { beside: markOf(tiles[at]), after: box !== undefined && x > (box.left + box.right) / 2, inGrid: true }
}
export function placeAt(point: Point): Place {
  const stack = document.elementsFromPoint(point.x, point.y)
  const [under] = stack
  const row = under?.closest<HTMLElement>('[data-path]')
  const box = row?.getBoundingClientRect()
  const uncaught = stack.find((one) => !one.matches('.catch'))
  return {
    root: workspace.activeSpace?.root,
    row:
      row && box
        ? {
            path: row.dataset.path ?? '',
            folder: row.hasAttribute('aria-expanded'),
            along: box.height ? (point.y - box.top) / box.height : 0.5,
          }
        : null,
    rest: Boolean(under?.closest('[data-space-rest]')),
    space: uncaught?.closest('[data-space-drop]')?.getAttribute('data-space-drop') ?? null,
    chat: under?.closest('[data-chat-drop]')?.getAttribute('data-chat-drop') ?? null,
    kept: under ? keptAt(under, point) : null,
  }
}
export function landsAt<Code extends object>(
  code: Code | Promise<Code>,
  point: Point,
  land: (code: Code, place: Dropped) => void,
  lost: () => void = () => undefined,
): void {
  const place = placeAt(point)
  const run = (one: Code) => {
    if (samePath(place.root, workspace.activeSpace?.root)) land(one, place as Dropped)
    else lost()
  }
  const missed = (error: unknown) => {
    lost()
    throw error
  }
  if (code instanceof Promise) void code.then(run, missed)
  else run(code)
}

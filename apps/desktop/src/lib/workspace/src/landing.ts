import { type Landing, paneAround, zoneAt } from '../../panes/src/api'
import { workspace } from './workspace.svelte'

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

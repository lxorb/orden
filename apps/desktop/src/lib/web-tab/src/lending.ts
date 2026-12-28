import type { WebLent } from '@orden/contracts'
import { pages } from './pages.svelte'
import { NOTHING, type Room } from './placing'

const UNSEEN: Room = { ...NOTHING, pane: { x: 0, y: 0, width: 1280, height: 800 } }
export async function lend(tabId: string, as: WebLent): Promise<void> {
  const page = pages.of(tabId)
  page.url ??= as.url
  page.path = as.path
  if (!page.live) page.own = as.own
  pages.act(tabId, page, { to: 'lend', room: UNSEEN })
  while (page.opening) await page.opening
  if (page.onScreen || page.url === null || page.life.at === 'over') return
  if (!page.live) return pages.build(tabId, page)
  await pages.thaw(tabId)
  await pages.settle(tabId, page)
}
export function unlend(tabId: string): void {
  const page = pages.peek(tabId)
  if (!page?.lent) return
  pages.act(tabId, page, { to: 'unlend' })
  if (!page.onScreen) pages.hide(tabId)
}

import type { WebLent } from '@orden/contracts'
import { pages } from './pages.svelte'

export async function lend(tabId: string, as: WebLent): Promise<void> {
  const page = pages.of(tabId)
  page.url ??= as.url
  page.path = as.path
  if (!page.live) page.own = as.own
  page.put({ lent: true })
  while (page.opening) await page.opening
  if (page.onScreen || page.url === null || page.life.at === 'over') return
  if (!page.live) return pages.build(tabId, page)
  await pages.thaw(tabId)
}
export function unlend(tabId: string): void {
  const page = pages.peek(tabId)
  if (!page?.lent) return
  page.put({ lent: false })
  if (!page.onScreen) pages.hide(tabId)
}

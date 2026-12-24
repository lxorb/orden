import { agentMarks } from '../../workspace/src/api'
import { invoke } from '../../platform/src/api'
import type { Page } from './pages.svelte'
import { grants, siteOf } from './permissions.svelte'
import { FROZEN_AFTER, mayPark, overCap, rest as judged, type Resting } from './resting'
import { saver } from './saver.svelte'

export interface Held {
  each(): [string, Page][]
  peek(tabId: string): Page | undefined
  park(tabId: string, may: (page: Page) => boolean): Promise<void>
  rest(tabId: string): Promise<void>
}
function resting(id: string, page: Page): Resting {
  const site = siteOf(page.url)
  const allowed = (ask: 'camera' | 'microphone' | 'notifications') => grants.said(site, ask, page.inPrivate) === 'allow'
  const acting = id in agentMarks.on || page.lent
  return { id, page, busy: acting || allowed('camera') || allowed('microphone') || allowed('notifications') }
}
function park(pages: Held, tabId: string): void {
  void pages.park(tabId, (page) => mayPark(resting(tabId, page), Date.now()))
}
export function rest(pages: Held, tabId: string, refused = false): void {
  const page = pages.peek(tabId)
  if (!page?.live || page.onScreen) return
  const one = resting(tabId, page)
  clearTimeout(page.resting)
  page.resting = undefined
  const { act, again } = refused ? { act: null, again: FROZEN_AFTER } : judged(one, saver.mode, Date.now())
  if (act === 'park') park(pages, tabId)
  if (act === 'freeze') {
    page.become({ to: 'frozen', on: true })
    void lull(pages, tabId, page)
  }
  if (again !== null) page.resting = setTimeout(() => void pages.rest(tabId), again)
}
export function lull(pages: Held, tabId: string, page: Page): Promise<void> {
  page.lulling = page.lulling.then(async () => {
    if (page.frozen) await page.shooting
    const asked = { tab: tabId, paused: page.frozen }
    const done = await invoke<boolean | undefined>('web_pause', asked).catch(() => false)
    if (!asked.paused || done !== false || !page.frozen) return
    page.become({ to: 'frozen', on: false })
    rest(pages, tabId, true)
  })
  return page.lulling
}
export function bound(pages: Held): void {
  const all = pages.each().map(([id, page]) => resting(id, page))
  for (const id of overCap(all, saver.mode, Date.now())) park(pages, id)
}

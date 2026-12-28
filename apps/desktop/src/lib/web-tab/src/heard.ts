import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { WebPageHeard } from '../../crate/src/api'
import type { Hear } from '../../windows/src/api'
import { mute } from './mute'
import type { Page } from './pages.svelte'
import { siteOf } from './permissions.svelte'
import { answer } from './passed.svelte'
import { asideFor, isMuted, keepZoom } from './sites'
import { unfill } from './unfill'
import { settled } from './upgrade'

const zooming = onceLoaded(() => import('./zoom'))
export type Said = WebPageHeard
export type NotArrived = Pick<Extract<Said, { said: 'arrived' }>, 'url' | 'failure'>
export type Go = (tab: string, url: string) => void
export function heard(
  page: Page,
  said: Said,
  go?: Go,
  crashed?: (tab: string) => void,
  failed?: (tab: string, not: NotArrived) => void,
  closed?: (tab: string) => void,
): void {
  switch (said.said) {
    case 'sound': {
      if (page.playing && !said.playing) page.heard = Date.now()
      page.playing = said.playing
      const quiet = isMuted(siteOf(page.url), asideFor(said.tab, page))
      if (said.playing) mute(said.tab, page, quiet)
      return
    }
    case 'fill':
      page.filling = said.on && page.onScreen
      if (said.on && !page.onScreen) unfill(said.tab)
      return
    case 'zoom':
      page.zoom = said.factor
      keepZoom(siteOf(page.url), said.factor, asideFor(said.tab, page))
      return
    case 'step': {
      const { tab, step } = said
      void pressLoaded(zooming).then(({ zoomStep }) => zoomStep(tab, page, step))
      return
    }
    case 'crashed':
      crashed?.(said.tab)
      return
    case 'closed':
      closed?.(said.tab)
      return
    case 'arrived': {
      const upgrade = page.upgrade
      const now = upgrade ? settled(upgrade, said.url, said.failure) : 'unrelated'
      if (upgrade && now !== 'unrelated') {
        page.upgrade = null
        if (now === 'fallback') {
          go?.(said.tab, upgrade.fallback)
          return
        }
      }
      failed?.(said.tab, { url: said.url, failure: said.failure })
      return
    }
  }
}
export async function listening(
  hear: Hear,
  page: (tab: string) => Page | undefined,
  go: Go,
  crashed: (tab: string) => void,
  failed?: (tab: string, not: NotArrived) => void,
  closed?: (tab: string) => void,
): Promise<void> {
  await hear('orden://web-page', (said) => {
    const one = page(said.tab)
    if (one) heard(one, said, go, crashed, failed, closed)
  })
  await hear('orden://web-found', ({ tab, count, at }) => {
    const one = page(tab)
    if (one) Object.assign(one.find, { count, at })
  })
  await hear('orden://web-unplayable', ({ tab }) => {
    const one = page(tab)
    if (one) one.unplayable = true
  })
  await hear('orden://web-passed', (said) => {
    const one = page(said.tab)
    if (one) answer(said, one)
  })
}

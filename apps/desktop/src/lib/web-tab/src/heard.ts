import { onceLoaded, pressLoaded } from '@orden/contracts'
import { sinceNow } from '../../platform/src/api'
import type { WebPageHeard } from '../../crate/src/api'
import type { Hear } from '../../windows/src/api'
import { mute } from './mute'
import type { Page } from './pages.svelte'
import { siteOf } from './permissions.svelte'
import { answer } from './passed.svelte'
import { asideFor, isMuted, keepZoom } from './sites'
import { unfill } from './unfill'

const zooming = onceLoaded(() => import('./zoom'))
export type Said = WebPageHeard
export function heard(page: Page, said: Said, closed?: (tab: string) => void): void {
  switch (said.said) {
    case 'sound': {
      if (page.playing && !said.playing) page.heard = sinceNow()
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
    case 'closed':
      closed?.(said.tab)
      return
  }
}
export async function listening(
  hear: Hear,
  page: (tab: string) => Page | undefined,
  closed?: (tab: string) => void,
): Promise<void> {
  await hear('orden://web-page', (said) => {
    const one = page(said.tab)
    if (one) heard(one, said, closed)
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

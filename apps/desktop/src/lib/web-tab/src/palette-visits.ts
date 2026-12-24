import type { PaletteVisits } from '@orden/contracts'
import { pages } from './pages.svelte'
import { upgradeOf } from './upgrade'
import { visited } from './visited'

export const visits: PaletteVisits = {
  list: () => visited.all(),
  forget: (url) => visited.remove(url),
  opened: (tab, typed, url) => {
    pages.of(tab).upgrade = upgradeOf(typed, url)
  },
}

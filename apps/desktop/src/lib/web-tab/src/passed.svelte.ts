import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { Passed } from '../../crate/src/api'
import { fullscreen } from '../../ui-kit/src/api'
import { heard } from '../../shortcuts/src/api'
import type { Page } from './pages.svelte'
import { sought } from './seek'

const extending = onceLoaded(() => import('./extensions.svelte'))
export const addressing = $state<{ asked: { page: Page } | null }>({ asked: null })
export function answer({ tab, key }: Passed, page: Page): void {
  switch (key) {
    case 'shift-shift':
      heard('Shift')
      return
    case 'ctrl-ctrl':
      heard('Control')
      return
    case 'alt-alt':
      heard('Alt')
      return
    case 'meta-meta':
      heard('Meta')
      return
    case 'address':
      addressing.asked = { page }
      return
    case 'escape':
      if (fullscreen.hides) void fullscreen.leave()
      return
    case 'find':
    case 'next':
    case 'previous':
      sought(tab, page, key)
      return
    case 'install': {
      const { url } = page
      if (url) void pressLoaded(extending).then((one) => one.extensions.installFrom(tab, url))
    }
  }
}

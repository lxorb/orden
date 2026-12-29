import { offeredHere, SHORTCUTS, shortcuts } from '../../shortcuts/src/api'
import { invoke, isDesktop } from '../../platform/src/api'
import { tabLetters } from '../../tab-strip/src/api'
import { extensions } from './extensions.svelte'
import { appKeys, extensionKeys } from './keys'

let handing = false
export function handAppKeys(): void {
  if (handing || !isDesktop) return
  handing = true
  void tabLetters().then(({ essentialLetters }) =>
    $effect.root(() => {
      $effect(() => {
        const letters = Object.values(essentialLetters.given)
        const own = appKeys(SHORTCUTS, (id) => shortcuts.keyFor(id), offeredHere, letters, shortcuts.platform)
        const keys = [...own, ...extensionKeys(extensions.list, shortcuts.platform)]
        void invoke('web_keys_app', { keys }).catch(() => undefined)
      })
    }),
  )
}

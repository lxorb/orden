import { offeredHere, SHORTCUTS, shortcuts } from '../../shortcuts/src/api'
import { invoke, isDesktop } from '../../platform/src/api'
import { tabLetters } from '../../tab-strip/src/api'
import { extensions } from './extensions.svelte'
import { appKeyOf, appKeys, extensionKeys } from './keys'

const PLACES = Array.from({ length: 9 }, (_, at) => `Mod-${at + 1}`)
let handing = false
export function handAppKeys(): void {
  if (handing || !isDesktop) return
  handing = true
  void tabLetters().then(({ essentialLetters }) =>
    $effect.root(() => {
      $effect(() => {
        const own = appKeys(SHORTCUTS, (id) => shortcuts.keyFor(id), offeredHere, shortcuts.platform)
        const letters = Object.values(essentialLetters.given).map((letter) => `Alt-${letter.toLowerCase()}`)
        const fixed = [...letters, ...PLACES].flatMap((chord) => {
          const one = appKeyOf(chord, shortcuts.platform)
          return one ? [{ ...one, yields: false }] : []
        })
        const keys = [...own, ...fixed, ...extensionKeys(extensions.list, shortcuts.platform)]
        void invoke('web_keys_app', { keys }).catch(() => undefined)
      })
    }),
  )
}

import Link from 'lucide/dist/esm/icons/link.mjs'
import RotateCw from 'lucide/dist/esm/icons/rotate-cw.mjs'
import Volume2 from 'lucide/dist/esm/icons/volume-2.mjs'
import VolumeX from 'lucide/dist/esm/icons/volume-x.mjs'
import type { TabKindParts, TabMenuEntry } from '@orden/contracts'
import { shortcuts } from '../../shortcuts/src/api'
import { copyText } from '../../ui-controls/src/api'
import { workspace } from '../../workspace/src/api'
import { muteSite } from './mute'
import { pages } from './pages.svelte'

function menu(id: string): TabMenuEntry[] {
  const tab = workspace.tabs.find((one) => one.id === id)
  if (tab?.kind !== 'web') return []
  const url = pages.addressOf(tab.id) ?? tab.address ?? null
  return [
    {
      label: 'Reload',
      icon: RotateCw,
      disabled: url === null,
      run: () => void pages.step(tab.id, 'reload'),
    },
    {
      label: 'Copy link',
      icon: Link,
      disabled: url === null,
      run: () => {
        if (url !== null) void copyText(url)
      },
    },
    {
      label: pages.of(tab.id).muted ? 'Unmute site' : 'Mute site',
      icon: pages.of(tab.id).muted ? Volume2 : VolumeX,
      hint: shortcuts.hint('web.mute'),
      disabled: url === null,
      run: () => void muteSite(tab.id, !pages.of(tab.id).muted),
    },
  ]
}
export const webTabKind: TabKindParts = { menu }

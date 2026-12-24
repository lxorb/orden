import { blank } from '@orden/pass/envelope'
import type { ItemKind } from '@orden/pass/types'
import WandSparkles from 'lucide/dist/esm/icons/wand-sparkles.mjs'
import { type MenuEntry, DIVIDER, menu } from '../../ui-kit/src/api'
import { KIND_ICONS } from './icons'
import { pass } from './store.svelte'
import { TEMPLATES } from './templates'
import type { PassUi } from './ui.svelte'

function templateEntries(ui: PassUi): MenuEntry[] {
  return TEMPLATES.map((one) => ({
    label: one.label,
    icon: one.icon,
    run: () => void ui.newItem(one.content()),
  }))
}
export function newItemEntries(ui: PassUi, at: { x: number; y: number }): MenuEntry[] {
  const others = () => {
    const event = new MouseEvent('contextmenu', { clientX: at.x, clientY: at.y })
    setTimeout(() => menu.show(event, templateEntries(ui), { until: pass.opened, title: 'Other' }), 0)
  }
  const own = (kind: ItemKind, label: string) => ({
    label,
    icon: KIND_ICONS[kind],
    run: () => void ui.newItem(blank(kind)),
  })
  return [
    own('login', 'Login'),
    own('alias', 'Alias'),
    own('card', 'Card'),
    own('note', 'Note'),
    own('identity', 'Identity'),
    {
      label: 'Other',
      icon: KIND_ICONS.custom,
      run: others,
      more: () => Promise.resolve(templateEntries(ui)),
    },
    DIVIDER,
    {
      label: 'Password',
      icon: WandSparkles,
      run: () => (ui.sheet = { kind: 'generator', use: null }),
    },
  ]
}

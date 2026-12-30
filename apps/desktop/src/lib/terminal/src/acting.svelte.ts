import { webPages } from '@orden/contracts'
import type { Terminal } from '@xterm/xterm'
import ClipboardPaste from 'lucide/dist/esm/icons/clipboard-paste.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import Eraser from 'lucide/dist/esm/icons/eraser.mjs'
import SquareDashedText from 'lucide/dist/esm/icons/square-dashed-text.mjs'
import TextSearch from 'lucide/dist/esm/icons/text-search.mjs'
import { BY_ID, shortcuts } from '../../shortcuts/src/api'
import { copyText } from '../../ui-controls/src/api'
import { DIVIDER, mayBeCommand, menu, type MenuEntry, showCombination } from '../../ui-kit/src/api'
import { type Both, bothOf, keysOf } from './both'
import { actingOf, appRoute, imageKey, imageKeyTyped, type Route, routeKey, shellRoute, typedBy } from './keys'
import { chosenText } from './links'
import { shells, SIZES, type Way } from './shells.svelte'

export interface Asking extends Both {
  key: string
  label: string
  event: KeyboardEvent
}
type Act = Exclude<Route, 'shell' | 'app' | 'ask'>
function commandOf(event: KeyboardEvent): string | null {
  return mayBeCommand(event) ? (shortcuts.commandOn(event)?.id ?? null) : null
}
export class Acting {
  asking = $state.raw<Asking | null>(null)
  private readonly acts: Readonly<Record<Act, () => unknown>>
  constructor(
    private readonly term: Terminal,
    its: Readonly<Record<'paste' | 'find' | 'clear', () => unknown>>,
    private readonly picture: (key: string) => boolean,
  ) {
    this.acts = {
      ...its,
      copy: () => {
        const chosen = chosenText(term)
        if (chosen) void copyText(chosen)
      },
      'select-all': () => term.selectAll(),
      'zoom-in': () => shells.setSize(shells.size + 1),
      'zoom-out': () => shells.setSize(shells.size - 1),
      'zoom-reset': () => shells.setSize(SIZES.initial),
    }
  }
  copy() {
    this.acts.copy()
  }
  pressed(event: KeyboardEvent): boolean {
    const { platform } = shortcuts
    const command = commandOf(event)
    const finds = shortcuts.pressed('edit.find', event)
    const mine = (id: string) => shortcuts.changed(id)
    const route = routeKey(event, platform, command, finds, shells.ways, shells.asksFirst.on, mine)
    if (route === 'app' || route === 'paste') return false
    if (route === 'shell' || route === 'ask') event.stopPropagation()
    if (route === 'shell' && !(imageKey(event, platform) && this.picture(imageKeyTyped(event)))) return true
    event.preventDefault()
    if (route === 'ask') this.ask(event, actingOf(command, finds))
    else if (route !== 'shell') this.acts[route]()
    return false
  }
  private ask(event: KeyboardEvent, acting: string | null) {
    const both = acting === null ? null : bothOf(acting, keysOf(event), shortcuts.platform)
    if (!both) return
    this.asking = {
      ...both,
      key: showCombination(shortcuts.keyFor(both.id) ?? '', shortcuts.platform),
      label: BY_ID.get(both.id)?.label() ?? both.id,
      event,
    }
  }
  answer(way: Way | null) {
    const asked = this.asking
    this.asking = null
    if (!asked || way === null) {
      this.term.focus()
      return
    }
    const { event, id } = asked
    shells.setWay(id, way)
    const route = way === 'app' ? appRoute(id) : shellRoute(event, shortcuts.platform)
    if (route === 'app') {
      const { key, code, ctrlKey: ctrl, shiftKey: shift, altKey: alt, metaKey: meta } = event
      webPages().replayKey({ key, code, ctrl, shift, alt, meta, repeat: false, down: true })
      return
    }
    this.term.focus()
    if (route === 'shell') {
      const typed = typedBy(event)
      if (typed !== null) this.term.input(typed, true)
    } else if (route !== 'ask') this.acts[route]()
  }
  show(event: MouseEvent, more: MenuEntry[]) {
    const { platform } = shortcuts
    const hint = (elsewhere: string, mac: string) => showCombination(platform === 'mac' ? mac : elsewhere, platform)
    menu.show('outside', event, [
      {
        label: 'Copy',
        icon: Copy,
        hint: hint('Ctrl-Shift-c', 'Mod-c'),
        disabled: !this.term.hasSelection(),
        run: this.acts.copy,
      },
      { label: 'Paste', icon: ClipboardPaste, hint: hint('Ctrl-Shift-v', 'Mod-v'), run: this.acts.paste },
      DIVIDER,
      { label: 'Select all', icon: SquareDashedText, run: this.acts['select-all'] },
      { label: 'Find', icon: TextSearch, hint: shortcuts.hint('edit.find'), run: this.acts.find },
      { label: 'Clear', icon: Eraser, run: this.acts.clear },
      ...more,
    ])
  }
}

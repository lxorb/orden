import { modes } from '../../modes/src/api'
import { type Shortcut, shortcuts, SHORTCUTS } from '../../shortcuts/src/api'
import { showCombination } from '../../ui-kit/src/api'
import type { Field } from './fields'

function shortcutKey(id: string): string {
  return `shortcuts.${id.replaceAll('.', '-')}`
}
export function vimField(): Field {
  return {
    kind: 'switch',
    key: 'shortcuts.vim',
    label: 'Vim keys',
    initial: false,
    get: () => modes.vim,
    set: (on) => modes.setVimKeys(on),
  }
}
export function shortcutField(one: Shortcut): Field {
  return {
    kind: 'text',
    key: shortcutKey(one.id),
    label: one.label(),
    hint: `The key that runs ${one.label()}, as the keys file writes it; empty for none.`,
    placeholder: '',
    initial: shortcuts.defaultFor(one.id) ?? '',
    shows: (key) => (key === '' ? 'Not set' : showCombination(key, shortcuts.platform)),
    check: (key) => {
      if (key === '') return null
      const holder = shortcuts.conflicts(one.id, key)[0]
      return (
        shortcuts.refuse(key, one.id) ??
        (holder ? `${showCombination(key, shortcuts.platform)} already runs ${holder.label()}.` : null)
      )
    },
    get: () => shortcuts.keyFor(one.id) ?? '',
    set: (key) => shortcuts.set(one.id, key === '' ? null : key),
  }
}
export function shortcutFields(): Field[] {
  return [vimField(), ...SHORTCUTS.filter((one) => one.scope !== 'fixed' && !one.alias).map(shortcutField)]
}

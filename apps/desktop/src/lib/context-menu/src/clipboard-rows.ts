import ClipboardPaste from 'lucide/dist/esm/icons/clipboard-paste.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import Scissors from 'lucide/dist/esm/icons/scissors.mjs'
import type { IconNode } from 'lucide'
import { nameFor, shortcuts } from '../../shortcuts/src/api'
import { copySelection, cutSelection } from '../../ui-controls/src/api'
import type { MenuItem } from '../../ui-kit/src/api'

const row = (command: string, icon: IconNode, disabled: boolean, run: () => unknown): MenuItem => ({
  label: nameFor(command),
  hint: shortcuts.hint(command),
  command,
  icon,
  disabled,
  run,
})
export function clipboardRows(on: { selected: boolean; locked: boolean; secret?: boolean; paste: () => unknown }) {
  const kept = !on.selected || on.secret === true
  return [
    row('fixed.cut', Scissors, kept || on.locked, cutSelection),
    row('fixed.copy', Copy, kept, copySelection),
    row('fixed.paste', ClipboardPaste, on.locked, on.paste),
  ]
}

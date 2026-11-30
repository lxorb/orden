import RotateCcw from 'lucide/dist/esm/icons/rotate-ccw.mjs'
import { menu, type MenuItem } from '../../ui-kit/src/api'
import type { Default } from './defaults'

export function resetRow(one: Default): MenuItem {
  return {
    label: `Reset to default (${one.said})`,
    icon: RotateCcw,
    disabled: one.held || one.locked,
    run: () => one.reset(),
  }
}
export function showReset(event: MouseEvent, one: Default): void {
  menu.show(event, [resetRow(one)])
}

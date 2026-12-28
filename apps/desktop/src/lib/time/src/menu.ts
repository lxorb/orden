import { onceLoaded, pressLoaded } from '@orden/contracts'
import Bell from 'lucide/dist/esm/icons/bell.mjs'
import CircleDot from 'lucide/dist/esm/icons/circle-dot.mjs'
import Download from 'lucide/dist/esm/icons/download.mjs'
import Shapes from 'lucide/dist/esm/icons/shapes.mjs'
import Upload from 'lucide/dist/esm/icons/upload.mjs'
import { sayNotice } from '@orden/contracts'
import { DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
import { time } from './time.svelte'

export function showTimeMenu(event: MouseEvent, manage: () => void): void {
  menu.show('app', event, [{ label: 'Activities', icon: Shapes, run: manage }, DIVIDER, ...trackingMenu()], {
    title: 'Time tracker',
  })
}
const keeping = onceLoaded(() => import('./keeping'))
export function trackingMenu(): MenuEntry[] {
  return [
    {
      label: 'Record what happens',
      icon: CircleDot,
      checked: time.recording,
      run: () => time.record(!time.recording),
    },
    {
      label: 'Reminders',
      icon: Bell,
      checked: time.reminding,
      run: () => time.remind(!time.reminding),
    },
    DIVIDER,
    { label: 'Export as CSV', icon: Download, run: () => void pressLoaded(keeping).then((one) => one.exportCsv()) },
    { label: 'Export as JSON', icon: Download, run: () => void pressLoaded(keeping).then((one) => one.exportJson()) },
    {
      label: 'Import',
      icon: Upload,
      run: () =>
        void pressLoaded(keeping)
          .then((one) => one.importJson())
          .then((said) => said && sayNotice(said)),
    },
  ]
}

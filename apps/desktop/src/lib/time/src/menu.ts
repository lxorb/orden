import Bell from 'lucide/dist/esm/icons/bell.mjs'
import CircleDot from 'lucide/dist/esm/icons/circle-dot.mjs'
import Download from 'lucide/dist/esm/icons/download.mjs'
import Upload from 'lucide/dist/esm/icons/upload.mjs'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { time } from './time.svelte'

export function trackingMenu(): MenuEntry[] {
  const keeping = () => import('./keeping')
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
    { label: 'Export as CSV', icon: Download, run: () => void keeping().then((one) => one.exportCsv()) },
    { label: 'Export as JSON', icon: Download, run: () => void keeping().then((one) => one.exportJson()) },
    { label: 'Import', icon: Upload, run: () => void keeping().then((one) => one.importJson()) },
  ]
}

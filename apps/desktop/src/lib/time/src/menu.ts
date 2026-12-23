import Bell from 'lucide/dist/esm/icons/bell.mjs'
import CircleDot from 'lucide/dist/esm/icons/circle-dot.mjs'
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs'
import Download from 'lucide/dist/esm/icons/download.mjs'
import Shapes from 'lucide/dist/esm/icons/shapes.mjs'
import Upload from 'lucide/dist/esm/icons/upload.mjs'
import { DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
import type { Place } from './counted'
import { tintOf } from './look'
import { time } from './time.svelte'

export function countAs(event: MouseEvent, { lane, key, name }: Place): void {
  event.preventDefault()
  const was = time.ruleFor(lane, key)?.activity ?? null
  const choice = (activity: string | null) => ({
    checked: activity === was,
    run: () => time.countAs(lane, key, activity),
  })
  menu.show(
    event,
    [
      ...time.activities
        .filter((one) => !one.archived || one.id === was)
        .map((one) => ({ label: one.name, dot: tintOf(one.id), ...choice(one.id) })),
      DIVIDER,
      { label: 'No activity', icon: CircleOff, ...choice(null) },
    ],
    { title: `Count as: ${name}` },
  )
}
export function showTimeMenu(event: MouseEvent, manage: () => void): void {
  menu.show(event, [{ label: 'Activities', icon: Shapes, run: manage }, DIVIDER, ...trackingMenu()], {
    title: 'Time tracker',
  })
}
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

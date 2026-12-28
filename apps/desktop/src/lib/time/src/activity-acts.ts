import Archive from 'lucide/dist/esm/icons/archive.mjs'
import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs'
import { DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
import type { Place } from './counted'
import { tintOf } from './look'
import type { Activity, Per } from './records'
import { time } from './time.svelte'

export const GOALS: readonly { per: Per; label: string }[] = [
  { per: 'day', label: 'Daily goal' },
  { per: 'week', label: 'Weekly goal' },
]
export function named(activity: Activity, field: HTMLInputElement): void {
  if (field.value.trim()) time.changeActivity(activity.id, { name: field.value })
  else field.value = activity.name
}
export function moves({ id }: Activity): MenuEntry[] {
  const at = time.live.findIndex((one) => one.id === id)
  const last = time.live.length - 1
  return [
    ...(at > 0 ? [{ label: 'Move up', icon: ArrowUp, run: () => time.moveActivity(id, at - 1) }] : []),
    ...(at >= 0 && at < last
      ? [{ label: 'Move down', icon: ArrowDown, run: () => time.moveActivity(id, at + 1) }]
      : []),
  ]
}
export function countAs(event: MouseEvent, { lane, key, name }: Place): void {
  event.preventDefault()
  const was = time.ruleFor(lane, key)?.activity ?? null
  const choice = (activity: string | null) => ({
    checked: activity === was,
    run: () => time.countAs(lane, key, activity),
  })
  menu.show(
    'app',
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
export const archiving = ({ id, archived }: Activity): MenuEntry => ({
  label: archived ? 'Unarchive' : 'Archive',
  icon: archived ? ArchiveRestore : Archive,
  run: () => time.changeActivity(id, { archived: !archived }),
})

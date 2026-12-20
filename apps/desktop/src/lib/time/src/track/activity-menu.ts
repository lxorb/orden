import Archive from 'lucide/dist/esm/icons/archive.mjs'
import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import Palette from 'lucide/dist/esm/icons/palette.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs'
import Target from 'lucide/dist/esm/icons/target.mjs'
import { accentIdFor } from '../../../theme/src/api'
import { DIVIDER, menu, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import { length } from '../look'
import type { Activity, Per } from '../records'
import { time } from '../time.svelte'
import { asks } from './asking.svelte'

export const GOALS: readonly { per: Per; label: string }[] = [
  { per: 'day', label: 'Daily goal' },
  { per: 'week', label: 'Weekly goal' },
]
export function goalWords(activity: string, per: Per): string {
  const goal = time.goalFor(activity, per)
  return goal ? length(goal.ms) : ''
}
async function rename(activity: Activity): Promise<void> {
  const said = await prompt.ask({ title: 'Rename', value: activity.name, placeholder: 'Name', confirmLabel: 'Save' })
  if (said?.trim()) time.changeActivity(activity.id, { name: said })
}
export async function newActivity(): Promise<void> {
  const said = await prompt.ask({ title: 'New activity', placeholder: 'Name', confirmLabel: 'Add' })
  const name = said?.trim()
  if (!name) return
  const same = time.activities.find((one) => one.name.toLocaleLowerCase() === name.toLocaleLowerCase())
  if (same?.archived) time.changeActivity(same.id, { archived: false })
  else if (!same) time.addActivity(name, accentIdFor(name))
}
export function archive(activity: Activity): void {
  time.changeActivity(activity.id, { archived: !activity.archived })
}
export async function remove(activity: Activity): Promise<boolean> {
  const sure = await prompt.confirm({
    title: `Delete ${activity.name}?`,
    detail: 'The time tracked for it stays, without an activity.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (sure) time.removeActivity(activity.id)
  return sure
}
function moves(activity: Activity): MenuEntry[] {
  const live = time.activities.filter((one) => !one.archived)
  const at = live.findIndex((one) => one.id === activity.id)
  if (at === -1) return []
  return [
    ...(at > 0 ? [{ label: 'Move up', icon: ArrowUp, run: () => time.moveActivity(activity.id, at - 1) }] : []),
    ...(at < live.length - 1
      ? [{ label: 'Move down', icon: ArrowDown, run: () => time.moveActivity(activity.id, at + 1) }]
      : []),
  ]
}
export function activityMenu(event: MouseEvent, activity: Activity, onedit: () => void): void {
  menu.show(
    event,
    [
      { label: 'Rename', icon: Pencil, run: () => void rename(activity) },
      { label: 'Colour', icon: Palette, run: () => (asks.colour = activity.id) },
      ...GOALS.map(({ per, label }) => ({
        label,
        icon: Target,
        detail: goalWords(activity.id, per),
        run: () => (asks.goal = { activity: activity.id, per }),
      })),
      DIVIDER,
      ...moves(activity),
      DIVIDER,
      { label: 'Edit activity', icon: SlidersHorizontal, run: onedit },
      {
        label: activity.archived ? 'Unarchive' : 'Archive',
        icon: activity.archived ? ArchiveRestore : Archive,
        run: () => archive(activity),
      },
    ],
    { title: activity.name },
  )
}

import Palette from 'lucide/dist/esm/icons/palette.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs'
import Target from 'lucide/dist/esm/icons/target.mjs'
import { DIVIDER, menu, prompt } from '../../../ui-kit/src/api'
import { archiving, GOALS, moves } from '../activity-acts'
import { length } from '../look'
import type { Activity, Per } from '../records'
import { time } from '../time.svelte'
import { asks } from './asking.svelte'

export function goalWords(activity: string, per: Per): string {
  const goal = time.goalFor(activity, per)
  return goal ? length(goal.ms) : ''
}
async function rename(activity: Activity): Promise<void> {
  const said = await prompt.ask('app', {
    title: 'Rename',
    value: activity.name,
    placeholder: 'Name',
    confirmLabel: 'Save',
  })
  if (said?.trim()) time.changeActivity(activity.id, { name: said })
}
export async function remove(activity: Activity): Promise<boolean> {
  const sure = await prompt.confirm('app', {
    title: `Delete ${activity.name}?`,
    detail: 'The time tracked for it stays, without an activity.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (sure) time.removeActivity(activity.id)
  return sure
}
export function activityMenu(event: MouseEvent, activity: Activity, onedit: () => void): void {
  menu.show(
    'app',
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
      archiving(activity),
    ],
    { title: activity.name },
  )
}

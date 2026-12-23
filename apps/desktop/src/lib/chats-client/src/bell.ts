import AtSign from 'lucide/dist/esm/icons/at-sign.mjs'
import Bell from 'lucide/dist/esm/icons/bell.mjs'
import BellOff from 'lucide/dist/esm/icons/bell-off.mjs'
import BellRing from 'lucide/dist/esm/icons/bell-ring.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Volume2 from 'lucide/dist/esm/icons/volume-2.mjs'
import VolumeX from 'lucide/dist/esm/icons/volume-x.mjs'
import type { IconNode } from 'lucide'
import type { Notify } from '@orden/chats'
import { isMuted, levelOf, MUTED_FOR_GOOD } from '@orden/chats/notify'
import { askToShow } from '../../notify/src/api'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import type { ChatEntry } from './shapes'
import { store } from './view/source.svelte'

const HOUR = 60 * 60 * 1000
const MUTE_HOURS = [1, 8, 24, 7 * 24] as const
export type Rung = Pick<ChatEntry, 'id' | 'notify' | 'mutedUntil' | 'members'>
export type Ring = 'all' | 'mentions' | 'off'
export function ringOf(notify: Notify | null, mutedUntil: number | null, members: number, now: number): Ring {
  if (isMuted(mutedUntil, now)) return 'off'
  const level = levelOf(notify, members)
  return level === 'nothing' ? 'off' : level
}
export function mutedUntil(hours: number | null, now: number): number {
  return hours === null ? MUTED_FOR_GOOD : now + hours * HOUR
}
function length(hours: number): string {
  return hours < 24 ? `${hours} h` : hours / 24 === 1 ? '1 day' : `${hours / 24} days`
}
export function bellRows({ id, notify, mutedUntil: muted, members }: Rung): MenuEntry[] {
  askToShow()
  const now = Date.now()
  const change = (level: Notify | null, until: number | null) => void store().notifyFor(id, level, until)
  const level = ringOf(notify, null, members, now)
  const levels: [Notify, string, IconNode][] = [
    ['all', 'All', BellRing],
    ['mentions', 'Mentions', AtSign],
    ['nothing', 'Nothing', BellOff],
  ]
  const rows: MenuEntry[] = levels.map(([value, label, icon]) => ({
    label,
    icon,
    checked: value === 'nothing' ? level === 'off' : level === value,
    run: () => change(value, muted),
  }))
  const mute: MenuEntry = isMuted(muted, now)
    ? { label: 'Unmute', icon: Volume2, run: () => change(notify, null) }
    : {
        label: 'Mute',
        icon: VolumeX,
        run: () => change(notify, mutedUntil(null, Date.now())),
        more: () =>
          Promise.resolve(
            MUTE_HOURS.map((hours) => ({
              label: length(hours),
              icon: Clock,
              run: () => change(notify, mutedUntil(hours, Date.now())),
            })),
          ),
      }
  return [...rows, DIVIDER, mute]
}
export const notificationsRow = (chat: Rung): MenuEntry => ({
  label: 'Notifications',
  icon: Bell,
  run: () => undefined,
  more: () => Promise.resolve(bellRows(chat)),
})

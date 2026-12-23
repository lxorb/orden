import CalendarClock from 'lucide/dist/esm/icons/calendar-clock.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Send from 'lucide/dist/esm/icons/send.mjs'
import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
import { localDate } from '../../../platform/src/api'
import { DIVIDER, type MenuEntry } from '../../../ui-kit/src/api'
import type { Scheduled } from '../shapes'
import { firstLine } from './body'
import type { ChatPage } from './chat.svelte'
import { laterChoices, tomorrowMorning } from './when'

export const laterTime = (at: number) => localDate(at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
export function whenRows(page: ChatPage, pick: (at: number) => void, from = tomorrowMorning(Date.now())): MenuEntry[] {
  return [
    ...laterChoices(Date.now()).map((one) => ({ label: one.label, icon: Clock, run: () => pick(one.at) })),
    DIVIDER,
    { label: 'Custom…', icon: CalendarClock, run: () => (page.timing = { at: from, pick }) },
  ]
}
export function scheduledRows(page: ChatPage, onedit: () => void): MenuEntry[] {
  return page.view.scheduled.map((one) => ({
    label: `${laterTime(one.sendAt)}  ${firstLine(one.post.body)}`,
    icon: Clock,
    run: () => undefined,
    more: () => Promise.resolve(rowsFor(page, one, onedit)),
  }))
}
function rowsFor(page: ChatPage, held: Scheduled, onedit: () => void): MenuEntry[] {
  const move = (sendAt: number | null) => {
    void page.reschedule(held.post, held.post.body, sendAt)
    page.stopRewriting(held)
  }
  return [
    {
      label: 'Edit',
      icon: Pencil,
      run: () => {
        page.doing = { t: 'rewrite', held }
        onedit()
      },
    },
    {
      label: 'Change time',
      icon: Clock,
      run: () => undefined,
      more: () => Promise.resolve(whenRows(page, move, held.sendAt)),
    },
    { label: 'Send now', icon: Send, run: () => move(null) },
    DIVIDER,
    {
      label: 'Delete',
      icon: Trash,
      danger: true,
      run: () => {
        page.remove(held.post.message)
        page.stopRewriting(held)
      },
    },
  ]
}

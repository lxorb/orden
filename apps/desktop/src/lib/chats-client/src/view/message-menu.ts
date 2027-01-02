import FileDown from 'lucide/dist/esm/icons/file-down.mjs'
import Quote from 'lucide/dist/esm/icons/quote.mjs'
import AlarmClock from 'lucide/dist/esm/icons/alarm-clock.mjs'
import BellOff from 'lucide/dist/esm/icons/bell-off.mjs'
import Bookmark from 'lucide/dist/esm/icons/bookmark.mjs'
import CalendarClock from 'lucide/dist/esm/icons/calendar-clock.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import Forward from 'lucide/dist/esm/icons/forward.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import ListChecks from 'lucide/dist/esm/icons/list-checks.mjs'
import Mail from 'lucide/dist/esm/icons/mail.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
import Pin from 'lucide/dist/esm/icons/pin.mjs'
import Reply from 'lucide/dist/esm/icons/reply.mjs'
import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
import { may, type Message } from '@orden/chats'
import { chatLink } from '@orden/chats/links'
import { copyText } from '../../../ui-controls/src/api'
import { DIVIDER, type MenuEntry } from '../../../ui-kit/src/api'
import { forward } from './forward'
import { host } from './host'
import type { ChatPage } from './chat.svelte'
import { moderationRows } from './moderate.svelte'
import { askReminder } from './remind'
import { remindTimes, remindWords } from './remind-times'
import { reminders } from './reminders.svelte'
import { saved } from './saved.svelte'

export interface Sheet {
  show: (event: MouseEvent, message: Message) => void
  point: (event: PointerEvent) => void
  acting: () => string | null
}
export const TILED: readonly string[] = ['Reply', 'Quote', 'Forward', 'Copy text']
function reminderRows(page: ChatPage, message: Message): MenuEntry {
  const held = reminders.find(page.id, message.id)
  const custom = () => void askReminder(page.id, message)
  return {
    label: held ? 'Change reminder' : 'Add a reminder',
    icon: AlarmClock,
    hint: held ? remindWords(held.at) : undefined,
    run: custom,
    more: () =>
      Promise.resolve([
        ...remindTimes(new Date()).map((one) => ({
          label: one.label,
          icon: Clock,
          run: () => void reminders.add(page.id, message, one.at),
        })),
        { label: 'Custom…', icon: CalendarClock, run: custom },
        ...(held
          ? [
              DIVIDER,
              { label: 'Cancel reminder', icon: BellOff, danger: true, run: () => void reminders.cancel(held.id) },
            ]
          : []),
      ]),
  }
}
export function messageMenu(
  page: ChatPage,
  message: Message,
  { answer, touch = false }: { answer?: (() => void) | undefined; touch?: boolean } = {},
): MenuEntry[] {
  if (message.deleted) return []
  const { canPost } = page
  const { role, meta } = page.view
  const { posting } = meta
  const { saveAsNote, addAsTask } = host()
  const mine = page.me !== null && message.author === page.me
  const quoting = canPost
    ? [{ label: 'Quote', icon: Quote, run: answer ?? (() => (page.doing = { t: 'quote', message })) }]
    : []
  const removing: MenuEntry[] =
    (mine && may(role, 'delete-own', posting)) || may(role, 'delete-any', posting)
      ? [DIVIDER, { label: 'Delete message', icon: Trash, danger: true, run: () => page.remove(message.id) }]
      : []
  return [
    ...(touch && canPost ? [{ label: 'Reply', icon: Reply, run: answer ?? (() => page.reply(message.id)) }] : []),
    ...(touch
      ? [...quoting, { label: 'Forward', icon: Forward, run: () => void forward(page, message) }, DIVIDER]
      : []),
    { label: 'Mark unread', icon: Mail, run: () => page.view.markUnread(message.seq) },
    { label: 'Copy text', icon: Copy, run: () => void copyText(message.body) },
    DIVIDER,
    ...(may(role, 'pin', posting)
      ? [
          {
            label: message.pinned ? 'Unpin message' : 'Pin message',
            icon: message.pinned ? PinOff : Pin,
            run: () => page.pin(message),
          },
        ]
      : []),
    {
      label: 'Save message',
      icon: Bookmark,
      checked: saved.has(page.id, message.id),
      run: () => saved.toggle(page.id, message),
    },
    { label: 'Copy link', icon: Link, run: () => void copyText(chatLink(page.id, message.id)) },
    reminderRows(page, message),
    DIVIDER,
    ...(touch ? [] : quoting),
    ...(mine && may(role, 'edit-own', posting) && !message.poll
      ? [
          {
            label: 'Edit message',
            icon: Pencil,
            run: () => (page.doing = { t: 'edit', id: message.id, replies: answer !== undefined }),
          },
        ]
      : []),
    ...(addAsTask ? [{ label: 'Add as task', icon: ListChecks, run: () => addAsTask(page, message) }] : []),
    ...(saveAsNote && host().keeps(page.entry)
      ? [{ label: 'Save as note', icon: FileDown, run: () => void saveAsNote(page, message) }]
      : []),
    ...removing,
    ...moderationRows(page, message),
  ]
}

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
import { may, type Message, type Role } from '@orden/chats'
import { copyText } from '../../../ui-controls/src/api'
import { DIVIDER, type MenuEntry } from '../../../ui-kit/src/api'
import { host } from './host'
import type { ChatPage } from './chat.svelte'
import { moderationRows } from './moderate.svelte'
import { askReminder } from './remind'
import { remindTimes, remindWords } from './remind-times'
import { reminders } from './reminders.svelte'

export const TILED: readonly string[] = ['Reply', 'Quote', 'Forward', 'Copy text']
export interface MessageGestures {
  reply: () => void
  quote: () => void
  edit: () => void
  forward: () => void
}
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
  role: Role | null,
  gestures: MessageGestures,
  touch = false,
): MenuEntry[] {
  const posting = page.view.meta.posting
  const mine = page.me !== null && message.author === page.me
  const canPost = may(role, 'post', posting)
  const canKeep = host().saveAsNote !== null && host().keeps(page.entry)
  if (message.deleted) return []
  const removing: MenuEntry[] =
    (mine && may(role, 'delete-own', posting)) || may(role, 'delete-any', posting)
      ? [DIVIDER, { label: 'Delete message', icon: Trash, danger: true, run: () => page.remove(message.id) }]
      : []
  return [
    ...(touch && canPost ? [{ label: 'Reply', icon: Reply, run: gestures.reply }] : []),
    ...(touch && canPost ? [{ label: 'Quote', icon: Quote, run: gestures.quote }] : []),
    ...(touch ? [{ label: 'Forward', icon: Forward, run: gestures.forward }, DIVIDER] : []),
    { label: 'Mark unread', icon: Mail, run: () => page.markUnread(message) },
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
    { label: 'Save message', icon: Bookmark, checked: page.isSaved(message), run: () => page.save(message) },
    { label: 'Copy link', icon: Link, run: () => void page.copyLink(message) },
    reminderRows(page, message),
    DIVIDER,
    ...(canPost && !touch ? [{ label: 'Quote', icon: Quote, run: gestures.quote }] : []),
    ...(mine && may(role, 'edit-own', posting) && !message.poll
      ? [{ label: 'Edit message', icon: Pencil, run: gestures.edit }]
      : []),
    ...(host().addAsTask ? [{ label: 'Add as task', icon: ListChecks, run: () => page.addAsTask(message) }] : []),
    ...(canKeep ? [{ label: 'Save as note', icon: FileDown, run: () => void page.saveAsNote(message) }] : []),
    ...removing,
    ...moderationRows(page, message),
  ]
}

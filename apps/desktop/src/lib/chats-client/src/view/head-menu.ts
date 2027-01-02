import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Pin from 'lucide/dist/esm/icons/pin.mjs'
import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
import Search from 'lucide/dist/esm/icons/search.mjs'
import { may } from '@orden/chats'
import { type MenuEntry, prompt } from '../../../ui-kit/src/api'
import { notificationsRow } from '../bell'
import { firstLine } from './body'
import { host } from './host'
import type { ChatPage } from './chat.svelte'
import { NO_ANSWER } from './found'

async function pinnedRows(page: ChatPage): Promise<MenuEntry[]> {
  const list = await page.pinned()
  if (!list?.length)
    return [{ label: list ? 'Nothing is pinned' : NO_ANSWER, icon: PinOff, disabled: true, run: () => undefined }]
  return list.map((one) => ({
    label: `${page.nameOf(one.author)}: ${firstLine(one.body) || '…'}`,
    icon: Pin,
    run: () => void page.jump(one.id),
  }))
}
async function askTopic(page: ChatPage): Promise<void> {
  const next = await prompt.ask('chat', { title: 'Topic', value: page.view.meta.topic, confirmLabel: 'Save' })
  if (next !== null) page.topic(next)
}
export function headMenu(page: ChatPage): MenuEntry[] {
  return [
    ...(host().showsChats() ? [{ label: 'Search this chat', icon: Search, run: () => page.search() }] : []),
    { label: 'Pinned', icon: Pin, run: () => undefined, more: () => pinnedRows(page) },
    ...(page.entry ? [notificationsRow(page.entry)] : []),
    ...(may(page.view.role, 'topic', page.view.meta.posting)
      ? [{ label: 'Topic', icon: Pencil, run: () => void askTopic(page) }]
      : []),
  ]
}

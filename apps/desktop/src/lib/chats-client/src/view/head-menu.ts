import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Pin from 'lucide/dist/esm/icons/pin.mjs'
import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
import Search from 'lucide/dist/esm/icons/search.mjs'
import { may } from '@orden/chats'
import { type MenuEntry, prompt } from '../../../ui-kit/src/api'
import { notificationsRow } from '../bell'
import { firstLine } from './body'
import type { ChatPage } from './chat.svelte'
import { NO_ANSWER } from './found'
import { nameOf } from './people'

async function pinnedRows(page: ChatPage, space: string | null): Promise<MenuEntry[]> {
  const list = await page.pinned()
  if (!list?.length)
    return [{ label: list ? 'Nothing is pinned' : NO_ANSWER, icon: PinOff, disabled: true, run: () => undefined }]
  return list.map((one) => ({
    label: `${nameOf(one.author, page.members, space)}: ${firstLine(one.body) || '…'}`,
    icon: Pin,
    run: () => void page.jump(one.id),
  }))
}
async function askTopic(page: ChatPage): Promise<void> {
  const held = page.view.meta.topic
  const next = await prompt.ask({ title: 'Topic', value: held, confirmLabel: 'Save' })
  if (next !== null && next.trim() !== held) page.topic(next.trim())
}
export function headMenu(page: ChatPage, space: string | null): MenuEntry[] {
  return [
    { label: 'Search this chat', icon: Search, run: () => page.search() },
    { label: 'Pinned', icon: Pin, run: () => undefined, more: () => pinnedRows(page, space) },
    ...(page.entry ? [notificationsRow(page.entry)] : []),
    ...(may(page.view.role, 'topic', page.view.meta.posting)
      ? [{ label: 'Topic', icon: Pencil, run: () => void askTopic(page) }]
      : []),
  ]
}

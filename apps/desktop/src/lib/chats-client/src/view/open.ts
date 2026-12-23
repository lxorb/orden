import type { OpenHow } from '@orden/contracts'
import { chatLinkOf } from '@orden/chats/links'
import { account } from '../../../accounts/src/api'
import { until } from '../../../platform/src/api'
import { busy } from '../../../ui-kit/src/api'
import { chatsIn, chatsOn } from '../../../gates/src/api'
import { chatsView } from './chats-view.svelte'
import { host } from './host'
import { store } from './source.svelte'
import { chatName } from '../pointers'

const OFF_HERE = 'Chats are off in this space. Its owner or an admin turns them on in Settings, Space.'
export function chatsAreOn(): boolean {
  if (chatsOn()) return true
  busy.failed('Chats are off. The owner or an admin of a space turns them on in its settings.')
  return false
}
export { chatName }
export function openChat(path: string, how: OpenHow = {}, message?: string): void {
  if (!chatsAreOn()) return
  if (message) chatsView.jump = { path, message }
  host().showChat(path, chatName(path), how)
}
export async function openChatLink(href: string, how: OpenHow = {}): Promise<void> {
  const link = chatLinkOf(href)
  if (!link || !chatsAreOn()) return
  const chats = store()
  await until(() => chats.ready)
  const entry = chats.entry(link.chat)
  if (entry && host().opens(entry)) host().openEntry(entry, link.message, how)
  else busy.failed('that link could not be followed')
}
function takesChats(folder: string | null): folder is string {
  if (!chatsAreOn()) return false
  if (!account.me) {
    account.ask()
    return false
  }
  if (!folder || !host().canWrite(folder)) return false
  if (__ORDEN_APP__ !== 'orden' || chatsIn(folder)) return true
  busy.failed(OFF_HERE)
  return false
}
export function nameNewChat(category: string | null = null): void {
  const folder = host().activeRoot()
  if (!takesChats(folder)) return
  chatsView.naming = { what: 'new chat', folder, category }
  host().showChats()
}
export async function makeChat(folder: string, named: string, category: string | null = null): Promise<void> {
  if (!takesChats(folder)) return
  const name = chatName(named.trim() || host().freeName(folder, `Chat.chat`))
  const path = await store()
    .make(folder, name)
    .catch(() => null)
  if (!path) {
    busy.failed(`${name} could not be written.`)
    return
  }
  openChat(path)
  host().loadTree()
  const chat = category ? await store().chatAt(path) : null
  if (chat) await store().fileChat(chat, category, null)
}

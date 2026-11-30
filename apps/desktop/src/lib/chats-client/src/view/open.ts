import type { OpenHow } from '@orden/contracts'
import { chatLinkOf } from '@orden/chats/links'
import { account } from '../../../accounts/src/api'
import { busy } from '../../../ui-kit/src/api'
import { chatsIn, chatsOn } from '../../../gates/src/api'
import { chatsView } from './chats-view.svelte'
import { host } from './host'
import { store } from './source.svelte'
import { chatName } from '../pointers'

const jumps = new Map<string, string>()
export function takeJump(path: string): string | undefined {
  const message = jumps.get(path)
  jumps.delete(path)
  return message
}
const OFF_HERE = 'Chats are off in this space. Its owner or an admin turns them on in Settings, Space.'
export function chatsAreOn(): boolean {
  if (chatsOn()) return true
  busy.failed('Chats are off. The owner or an admin of a space turns them on in its settings.')
  return false
}
export { chatName }
export function openChat(path: string, how: OpenHow = {}, message?: string): void {
  if (!chatsAreOn()) return
  if (message) jumps.set(path, message)
  if (host().showChat(path, chatName(path), how) && message) for (const hear of hearers) hear(path)
}
export async function openChatLink(href: string, how: OpenHow = {}): Promise<void> {
  const link = chatLinkOf(href)
  if (!link || !chatsAreOn()) return
  const chats = store()
  for (let waited = 0; !chats.ready && waited < 8000; waited += 100) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const entry = chats.entry(link.chat)
  if (entry && host().opens(entry)) host().openEntry(entry, link.message, how)
  else busy.failed('that link could not be followed')
}
const hearers = new Set<(path: string) => void>()
export function hearJumps(hear: (path: string) => void): () => void {
  hearers.add(hear)
  return () => hearers.delete(hear)
}
export async function nameChat(typed: string): Promise<void> {
  const dir = chatsView.naming
  const category = chatsView.category
  if (dir === null) return
  chatsView.naming = null
  chatsView.category = null
  const path = await makeChat(dir, typed)
  const chat = path && category ? await store().chatAt(path) : null
  if (chat && category) await store().fileChat(chat, category, null)
}
export async function makeChat(folder?: string, named?: string): Promise<string | null> {
  if (!chatsAreOn()) return null
  if (!account.accountToken) {
    account.ask()
    return null
  }
  const dir = folder ?? host().activeRoot()
  if (!dir || !host().canWrite(dir)) return null
  if (__ORDEN_APP__ === 'orden' && !chatsIn(dir)) {
    busy.failed(OFF_HERE)
    return null
  }
  if (named === undefined) {
    chatsView.renaming = null
    chatsView.naming = dir
    host().showChats()
    return null
  }
  const name = chatName(named.trim() || host().freeName(dir, `Chat.chat`))
  const path = await store()
    .make(dir, name)
    .catch(() => null)
  if (!path) {
    busy.failed(`${name} could not be written.`)
    return null
  }
  openChat(path)
  host().loadTree()
  return path
}

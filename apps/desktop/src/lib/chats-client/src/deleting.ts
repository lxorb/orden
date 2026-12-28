import type { ChatRow } from '@orden/chats/wire'
import { isChatTarget } from '@orden/markdown/links'
import { account } from '../../accounts/src/api'
import { nameOf, samePath, within } from '../../platform/src/api'
import { holder, settled, Shelf } from '../../space-owed/src/api'
import { prompt, said } from '../../ui-kit/src/api'
import { endChat } from './http'
import { chatsUnder, pointersLeft } from './pointers'
import type { ChatEntry } from './shapes'
import { chats } from './store.svelte'

const owed = new Shelf<true>('orden:chat-ends', (value): value is true => value === true)

export async function mayDelete(paths: readonly string[]): Promise<boolean | null> {
  const asked = paths.filter((path) => isChatTarget(path))
  const full = chats.list.filter(
    (one) => one.lastSeq > 0 && asked.some((path) => one.path !== null && samePath(one.path, path)),
  )
  const [one] = full
  if (!one) return null
  const many = full.length > 1
  return prompt.confirm('chat', {
    title: many ? `Delete ${String(full.length)} chats with messages?` : `Delete ${one.name ?? 'this chat'}?`,
    detail: `${many ? 'They hold' : 'It holds'} messages. Deleting takes ${many ? 'them' : 'it'} out of the space into Recently deleted, and the messages are kept with the chat.`,
    confirmLabel: 'Delete',
    danger: true,
  })
}
export function mayDeleteChat(entry: ChatEntry): Promise<boolean> {
  if (entry.lastSeq === 0) return Promise.resolve(true)
  return prompt.confirm('chat', {
    title: `Delete ${entry.name ?? 'this chat'}?`,
    detail:
      'It holds messages. Deleting takes it out of the space into Recently deleted, and the messages are kept with the chat.',
    confirmLabel: 'Delete',
    danger: true,
  })
}
const staysOpen = (path: string) =>
  said.say(`${nameOf(path)} could not be read, so the deleted chat stays open for its members`)
export async function ending(paths: readonly string[]): Promise<() => Promise<void>> {
  const holes: string[] = []
  const read = await Promise.all(paths.map((path) => chatsUnder(path, (hole) => holes.push(hole))))
  const going = new Set(read.flat())
  const unknown = holes.filter((hole) => {
    const listed = chats.list.filter((one) => one.path !== null && within(hole, one.path) !== null)
    for (const one of listed) going.add(one.id)
    return !listed.length && (isChatTarget(hole) || !paths.includes(hole))
  })
  return async () => {
    if (holder() !== null) unknown.slice(0, 1).forEach(staysOpen)
    await endAll([...going], staysOpen)
  }
}
async function endAll(chats: readonly string[], unread: (path: string) => void): Promise<void> {
  const who = holder()
  const { signIn } = account
  if (who === null || !chats.length) return
  for (const chat of chats) owed.put(who, chat, true)
  const left = await pointersLeft(unread).catch(() => null)
  if (!left) return
  for (const chat of chats) {
    if (!signIn?.stands()) return
    if (left.includes(chat) || (await settled(endChat(signIn, chat)))) owed.paid(who, chat, true)
  }
}
export function endOwed(listed: readonly Pick<ChatRow, 'id' | 'file'>[]): Promise<void> {
  const waiting = Object.keys(owed.of(holder() ?? ''))
  const pointed = (chat: string) => listed.some((one) => one.id === chat && one.file)
  return endAll(
    waiting.filter((chat) => !pointed(chat)),
    () => undefined,
  )
}

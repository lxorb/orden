import { isChatTarget } from '@orden/markdown/links'
import { nameOf, samePath } from '../../platform/src/api'
import { prompt, said } from '../../ui-kit/src/api'
import { endChat } from './http'
import { chatsUnder, pointersLeft } from './pointers'
import type { ChatEntry } from './shapes'
import { chats } from './store.svelte'

export async function mayDelete(paths: readonly string[]): Promise<boolean | null> {
  const asked = paths.filter((path) => isChatTarget(path))
  const full = chats.list.filter(
    (one) => one.lastSeq > 0 && asked.some((path) => one.path !== null && samePath(one.path, path)),
  )
  const [one] = full
  if (!one) return null
  const many = full.length > 1
  return prompt.confirm({
    title: many ? `Delete ${String(full.length)} chats with messages?` : `Delete ${one.name ?? 'this chat'}?`,
    detail: `${many ? 'They hold' : 'It holds'} messages. Deleting takes ${many ? 'them' : 'it'} out of the space into Recently deleted, and the messages are kept with the chat.`,
    confirmLabel: 'Delete',
    danger: true,
  })
}
export function mayDeleteChat(entry: ChatEntry): Promise<boolean> {
  if (entry.lastSeq === 0) return Promise.resolve(true)
  return prompt.confirm({
    title: `Delete ${entry.name ?? 'this chat'}?`,
    detail:
      'It holds messages. Deleting takes it out of the space into Recently deleted, and the messages are kept with the chat.',
    confirmLabel: 'Delete',
    danger: true,
  })
}
export async function ending(paths: readonly string[]): Promise<() => Promise<void>> {
  const going = new Set((await Promise.all(paths.map(chatsUnder))).flat())
  return async () => {
    if (going.size === 0) return
    const left = await pointersLeft((path) =>
      said.say(`${nameOf(path)} could not be read, so the deleted chat stays open for its members`),
    ).catch(() => null)
    if (!left) return
    for (const chat of going) if (!left.includes(chat)) void endChat(chat)
  }
}

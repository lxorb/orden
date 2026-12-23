import { may, type Message } from '@orden/chats'
import { prompt, said } from '../../../ui-kit/src/api'
import type { ChatEntry } from '../shapes'
import type { ChatPage } from './chat.svelte'
import { host } from './host'
import { nameOf } from './people'
import { store } from './source.svelte'

function forwardTargets(list: readonly ChatEntry[]): ChatEntry[] {
  return list.filter((one) => host().opens(one) && may(one.role, 'post', one.meta.posting))
}
function forwarded(message: Message, author: string, from: string): string {
  const words = message.body.trim() || message.files.map((one) => one.name).join('\n')
  const quoted = words
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n')
  return `${quoted}\n\nForwarded from ${author} in #${from}`
}
export async function forward(page: ChatPage, message: Message): Promise<void> {
  const account = store().accountId
  const targets = forwardTargets(store().list.filter((one) => !host().retired(one.id)))
  const chosen = await prompt.find({
    title: 'Forward to',
    placeholder: 'Search chats',
    options: targets.map((one) => ({ id: one.id, label: `#${one.name ?? 'Chat'}` })),
  })
  if (!chosen) return
  const space = page.entry?.space ?? null
  const body = forwarded(message, nameOf(message.author, page.members, space), page.entry?.name ?? 'chat')
  await store().post(chosen, { body, account })
  said.say('Forwarded')
}

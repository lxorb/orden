import Ban from 'lucide/dist/esm/icons/ban.mjs'
import Flag from 'lucide/dist/esm/icons/flag.mjs'
import type { Message, Who } from '@orden/chats'
import { DIVIDER, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import type { ChatPage } from './chat.svelte'
import { people } from '../../../accounts/src/api'
import { accountOf, nameOf } from './people'
import { store } from './source.svelte'

export const REASONS: readonly { id: string; label: string }[] = [
  { id: 'spam', label: 'Spam' },
  { id: 'harassment', label: 'Harassment or bullying' },
  { id: 'hate', label: 'Hate' },
  { id: 'violence', label: 'Violence or threats' },
  { id: 'sexual', label: 'Sexual content' },
  { id: 'other', label: 'Something else' },
]
const SHOWN = 4000
class Told {
  words = $state<string | null>(null)
  chat = $state<string | null>(null)
  failed = $state(false)
  private timer: ReturnType<typeof setTimeout> | undefined
  say(chat: string, words: string, failed = false) {
    clearTimeout(this.timer)
    this.chat = chat
    this.words = words
    this.failed = failed
    this.timer = setTimeout(() => this.clear(), SHOWN)
  }
  clear() {
    clearTimeout(this.timer)
    this.words = null
  }
}
export const told = new Told()
function moderates(page: ChatPage, message: Message): boolean {
  return (
    page.me !== null &&
    page.me.startsWith('user:') &&
    message.author !== page.me &&
    !message.author.startsWith('program:') &&
    !message.deleted
  )
}
export async function reportMessage(page: ChatPage, message: Message): Promise<void> {
  const reason = await prompt.choose({
    title: 'Report this message',
    detail: 'Orden gets the message and your reason. The person who wrote it is not told.',
    options: [...REASONS],
  })
  if (!reason) return
  const sent = await store().report(page.id, { message: message.id }, reason)
  if (sent) told.say(page.id, 'Reported. Thank you.')
  else told.say(page.id, 'The report could not be sent. Try again.', true)
}
export async function blockPerson(chat: string, who: Who, name: string): Promise<void> {
  const sure = await prompt.confirm({
    title: `Block ${name}?`,
    detail:
      'You will not see their messages or get notifications from them. They are not told, and others still see them.',
    confirmLabel: 'Block',
    danger: true,
  })
  if (!sure) return
  if (await store().block(who)) told.say(chat, `${name} is blocked.`)
  else told.say(chat, `${name} could not be blocked. Try again.`, true)
}
export function blockedName(who: Who): string {
  const id = accountOf(who)
  return (id === null ? undefined : people.called(id)) ?? (id === null ? 'A guest' : 'Somebody')
}
export function moderationRows(page: ChatPage, message: Message): MenuEntry[] {
  if (!moderates(page, message)) return []
  const name = nameOf(message.author, page.members, page.entry?.space ?? null)
  return [
    DIVIDER,
    { label: 'Report', icon: Flag, danger: true, red: true, run: () => void reportMessage(page, message) },
    {
      label: `Block ${name}`,
      icon: Ban,
      danger: true,
      red: true,
      run: () => void blockPerson(page.id, message.author, name),
    },
  ]
}

import type { Arrived } from '@orden/contracts'
import { MOST_BODY, MOST_FILES } from '@orden/chats/limits'
import { account } from '../../accounts/src/api'
import { until } from '../../platform/src/api'
import { arrivedFrom, isPicture, sharedBytes, shareShown } from '../../share-sheet/src/api'
import ChatShare from './ChatShare.svelte'
import type { ChatNav } from './nav.svelte'

export interface ShareChats {
  readonly ready: boolean
  readonly accountId: string | null
  readonly list: readonly { id: string; space: string; name: string | null }[]
  owes(message: string): boolean
}
export type Share = (
  chat: string,
  draft: { body: string; account: string | null },
  files: readonly File[],
) => Promise<string>
export interface Sent {
  chat: string
  space: string
  where: string
}
const GONE = 400
const SOON = 1500
export function wordsOf(arrived: Arrived): string {
  const said = [arrived.subject, ...arrived.items.map((one) => one.text ?? '')].map((one) => one.trim())
  return said.filter((one, at) => one && said.indexOf(one) === at).join('\n\n')
}
export function messagesOf(
  body: string,
  arrived: Arrived,
  bytes: ReadonlyMap<number, Uint8Array>,
): { body: string; files: File[] }[] {
  const files = arrived.items.flatMap((item, at) => {
    const held = bytes.get(at)
    if (item.text !== null || !held?.length) return []
    const type = item.mime || (isPicture(item) ? 'image/png' : 'application/octet-stream')
    return [new File([new Uint8Array(held)], item.name || 'shared', { type })]
  })
  const long = new File([body], 'Shared.txt', { type: 'text/plain' })
  const said = long.size > MOST_BODY ? '' : body
  if (said !== body) files.unshift(long)
  const messages: { body: string; files: File[] }[] = []
  for (let at = 0; at < files.length; at += MOST_FILES)
    messages.push({ body: at === 0 ? said : '', files: files.slice(at, at + MOST_FILES) })
  return messages.length || !said ? messages : [{ body: said, files: [] }]
}
export async function askChat(
  json: string,
  word: string,
  nav: ChatNav,
  chats: ShareChats,
  share: Share,
): Promise<void> {
  const arrived = arrivedFrom(json)
  if (!arrived) return
  const bytes = await sharedBytes(arrived, word)
  await until(() => (chats.ready || chats.list.length > 0) && account.user !== null, Infinity)
  const { showOver, sayShared } = await shareShown()
  const posted: string[] = []
  const begun = new Map<string, ReturnType<typeof messagesOf>>()
  const sent = await new Promise<Sent | null>((settle) => {
    const close = showOver(ChatShare, {
      arrived,
      bytes,
      words: wordsOf(arrived),
      chats,
      here: nav.space,
      send: async (chat: string, words: string) => {
        const as = chats.accountId
        let left = begun.get(chat) ?? messagesOf(words, arrived, bytes)
        while (left[0]) {
          posted.push(await share(chat, { body: left[0].body, account: as }, left[0].files))
          begun.set(chat, (left = left.slice(1)))
        }
      },
      onsent: (one: Sent | null) => {
        settle(one)
        setTimeout(close, GONE)
      },
    })
  })
  if (!sent) return
  const went = await until(() => !posted.some((one) => chats.owes(one)), SOON)
  sayShared(`${went ? 'Sent to' : 'Waiting to send to'} ${sent.where}`, () => nav.open(sent.chat, sent.space))
}

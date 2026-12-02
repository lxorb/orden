import type { Arrived } from '@orden/contracts'
import { MOST_BODY, MOST_FILES } from '@orden/chats/limits'
import { account } from '../../accounts/src/api'
import { arrivedFrom, isPicture, sharedBytes, shareShown } from '../../share-sheet/src/api'
import ChatShare from './ChatShare.svelte'
import type { ChatNav } from './nav.svelte'
import { type Carrier, leave, outbox, type Parcel, type ParcelFile } from './outbox'

export interface ShareChats extends Carrier {
  readonly list: readonly { id: string; space: string; name: string | null }[]
}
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
export function parcelsOf(
  chat: string,
  body: string,
  arrived: Arrived,
  bytes: ReadonlyMap<number, Uint8Array>,
): Parcel[] {
  const files: ParcelFile[] = arrived.items.flatMap((item, at) => {
    const held = bytes.get(at)
    if (item.text !== null || !held?.length) return []
    const type = item.mime || (isPicture(item) ? 'image/png' : 'application/octet-stream')
    return [{ name: item.name || 'shared', type, bytes: held }]
  })
  const long = new TextEncoder().encode(body)
  const said = long.length > MOST_BODY ? '' : body
  if (said !== body) files.unshift({ name: 'Shared.txt', type: 'text/plain', bytes: long })
  const parcels: Parcel[] = []
  for (let at = 0; at < files.length; at += MOST_FILES)
    parcels.push({ chat, body: at === 0 ? said : '', files: files.slice(at, at + MOST_FILES) })
  return parcels.length || !said ? parcels : [{ chat, body: said, files: [] }]
}
let box: ReturnType<typeof outbox> | null = null
function boxOf(chats: ShareChats) {
  box ??= outbox(chats, () => void shareShown().then((one) => one.sayShared('A share could not be sent')))
  return box
}
export const watchOutbox = (chats: ShareChats): (() => void) => boxOf(chats).watch()
async function toAsk(chats: ShareChats): Promise<void> {
  while ((!chats.ready && !chats.list.length) || !account.user) await new Promise((done) => setTimeout(done, 200))
}
export async function askChat(json: string, word: string, nav: ChatNav, chats: ShareChats): Promise<void> {
  const arrived = arrivedFrom(json)
  if (!arrived) return
  const bytes = await sharedBytes(arrived, word)
  await toAsk(chats)
  const { showOver, sayShared } = await shareShown()
  const sent = await new Promise<Sent | null>((settle) => {
    const close = showOver(ChatShare, {
      arrived,
      bytes,
      words: wordsOf(arrived),
      chats,
      here: nav.space,
      send: (chat: string, body: string) => leave(parcelsOf(chat, body, arrived, bytes)),
      onsent: (one: Sent | null) => {
        settle(one)
        setTimeout(close, GONE)
      },
    })
  })
  if (!sent) return
  const soon = new Promise<boolean>((done) => setTimeout(done, SOON, false))
  const went = await Promise.race([boxOf(chats).flush(), soon])
  sayShared(`${went ? 'Sent to' : 'Waiting to send to'} ${sent.where}`, () => nav.open(sent.chat, sent.space))
}

import { chatPushLinkOf } from '@orden/chats/push'
import { answer, frameWord, heardLinks, method } from '../../platform/src/api'
import { letGo } from '../../share-sheet/src/api'
import type { ChatNav } from './nav.svelte'
import type { ShareChats } from './share'

export interface Handed {
  link: string
  reply: string
}
interface Listed {
  id: string
  space: string
}
interface Store {
  readonly ready: boolean
  readonly list: readonly Listed[]
  answer(chat: string, draft: { body: string; account?: string; parent?: string }): Promise<boolean>
}
const PATIENCE = 8000
export function handedOf(json: string): Handed {
  let said: unknown
  try {
    said = JSON.parse(json)
  } catch {
    said = null
  }
  const held = typeof said === 'object' && said !== null ? (said as Record<string, unknown>) : {}
  const words = (value: unknown) => (typeof value === 'string' ? value : '')
  return { link: words(held.link), reply: words(held.reply) }
}
export async function openHanded(
  handed: Handed,
  nav: ChatNav,
  chats: Store,
  waited: (ms: number) => Promise<void> = (ms) => new Promise((settle) => setTimeout(settle, ms)),
): Promise<boolean> {
  if (!handed.link) return false
  for (let spent = 0; !chats.ready && spent < PATIENCE; spent += 100) await waited(100)
  if (!nav.follow(handed.link, chats.list) || nav.chat === null) return false
  const reply = handed.reply.trim()
  const { as, parent } = chatPushLinkOf(handed.link) ?? {}
  if (reply)
    await chats.answer(nav.chat, { body: reply, ...(as ? { account: as } : {}), ...(parent ? { parent } : {}) })
  return true
}
export function watchHanded(nav: ChatNav, chats: Store & ShareChats): () => void {
  const hearing = heardLinks((link) => void openHanded({ link, reply: '' }, nav, chats))
  const read = method('handed')
  if (!read) return hearing
  let asking = false
  const look = async () => {
    const said = await frameWord()
    if (!said) return
    await openHanded(handedOf(read(said)), nav, chats)
    const shared = asking ? '' : (method('shared')?.(said) ?? '')
    if (!shared) return
    asking = true
    await import('./share')
      .then((one) => one.askChat(shared, said, nav, chats))
      .catch(() => undefined)
      .finally(() => {
        asking = false
        letGo(said, shared)
        if (method('shared')?.(said)) void look()
      })
  }
  answer('__ordenHanded', () => void look())
  void look()
  return () => {
    answer('__ordenHanded', undefined)
    hearing()
  }
}

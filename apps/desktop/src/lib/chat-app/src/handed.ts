import { answer, frameWord, heardLinks, isRecord, isString, method, parsed, until } from '../../platform/src/api'
import { letGo } from '../../share-sheet/src/api'
import type { ChatNav } from './nav.svelte'
import { type Answering, watchReplies } from './replies.svelte'
import type { Share, ShareChats } from './share'

interface Store {
  readonly ready: boolean
  readonly list: readonly { id: string; space: string }[]
}
export function linkIn(json: string): string {
  const said = parsed(json)
  return isRecord(said) && isString(said.link) ? said.link : ''
}
export async function openHanded(link: string, nav: ChatNav, chats: Store): Promise<boolean> {
  if (!link) return false
  await until(() => chats.ready)
  return nav.follow(link, chats.list)
}
export function watchHanded(nav: ChatNav, chats: Answering & ShareChats, share: Share): () => void {
  const hearing = heardLinks((link) => void openHanded(link, nav, chats))
  const read = method('handed')
  if (!read) return hearing
  const replies = watchReplies(chats)
  let asking = false
  const look = async () => {
    const said = await frameWord()
    if (!said) return
    await openHanded(linkIn(read(said)), nav, chats)
    const shared = asking ? '' : (method('shared')?.(said) ?? '')
    if (!shared) return
    asking = true
    await letGo(said, shared, async () => (await import('./share')).askChat(shared, said, nav, chats, share))
      .finally(() => (asking = false))
      .then(() => {
        if (method('shared')?.(said)) void look()
      })
      .catch(() => undefined)
  }
  answer('__ordenHanded', () => {
    replies.take()
    void look()
  })
  void look()
  return () => {
    answer('__ordenHanded', undefined)
    replies.stop()
    hearing()
  }
}

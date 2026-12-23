import { answer, frameWord, heardLinks, isRecord, isString, method, parsed } from '../../platform/src/api'
import { letGo } from '../../share-sheet/src/api'
import type { ChatNav } from './nav.svelte'
import { type Answering, watchReplies } from './replies.svelte'
import type { Share, ShareChats } from './share'

export function linkIn(json: string): string {
  const said = parsed(json)
  return isRecord(said) && isString(said.link) ? said.link : ''
}
export function watchHanded(
  nav: ChatNav,
  chats: Answering & ShareChats & { watch(listener: () => void): () => void },
  share: Share,
): () => void {
  const ask = (link = '') => nav.ask(link, chats.list)
  const ends = [heardLinks(ask), chats.watch(() => ask())]
  const read = method('handed')
  if (read) {
    const replies = watchReplies(chats)
    let asking = false
    const look = async () => {
      const said = await frameWord()
      if (!said) return
      ask(linkIn(read(said)))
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
    ends.push(replies.stop, () => answer('__ordenHanded', undefined))
  }
  return () => {
    for (const end of ends) end()
  }
}

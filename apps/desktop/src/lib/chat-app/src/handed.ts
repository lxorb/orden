import { eachHanded, heardLinks } from '../../platform/src/api'
import { eachShared } from '../../share-sheet/src/api'
import type { ChatNav } from './nav.svelte'
import { type Answering, watchReplies } from './replies.svelte'
import type { Share, ShareChats } from './share'

export function watchHanded(
  nav: ChatNav,
  chats: Answering & ShareChats & { watch(listener: () => void): () => void },
  share: Share,
): void {
  const ask = (link = '') => nav.ask(link, chats.list)
  heardLinks(ask)
  chats.watch(() => ask())
  const replies = watchReplies(chats)
  const shared = eachShared(async (said, word) => (await import('./share')).askChat(said, word, nav, chats, share))
  eachHanded(({ link }, word) => {
    replies.take()
    ask(link)
    shared(word)
  })
}

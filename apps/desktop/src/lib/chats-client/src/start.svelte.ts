import { registerSidebarPart } from '@orden/contracts'
import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { hub } from '../../hub/src/api'
import { chatsOn } from '../../gates/src/api'
import { isMobile, log } from '../../platform/src/api'
import { places } from './where'
import { chats } from './store.svelte'
import { unreadIn } from './unread'
import { holdsIn } from './view/here'

const who = () => (chatsOn() ? (account.user?.id ?? account.guest?.id ?? null) : null)
let followed = false
async function begin(): Promise<void> {
  const where = await places()
  if (where && !followed) {
    followed = true
    where.follow({
      seen: (root, paths) => chats.pointersSeen(root, paths),
      moved: (from, to) => void chats.pointerMoved(from, to),
      folderMoved: (from, to) => chats.folderMoved(from, to),
      lookAgain: () => void chats.lookAgain(),
    })
  }
  await chats.start(who())
}
const again = () => begin().catch((error: unknown) => log('warn', `chats: ${String(error)}`))
const reached = () => void again().then(() => chats.reconnected())
$effect.root(() => {
  $effect(() => {
    who()
    untrack(() => void again())
  })
})
registerSidebarPart({
  id: 'chats',
  unreadIn: (root) => (chatsOn() && account.accountToken ? unreadIn(chats.list, root, Date.now()) : 0),
  holdsIn: (root) => chatsOn() && !!account.accountToken && holdsIn(chats.list, root),
})
account.forgetWithSession((_kept, accountGone) => void chats.forget(accountGone))
hub.on('chat', (frame) => chats.poked(frame.said))
hub.on('chats', () => chats.relisted())
hub.opened(reached)
if (typeof window !== 'undefined') {
  window.addEventListener('online', reached)
  window.addEventListener('focus', () => void again())
}
if (!isMobile && __ORDEN_APP__ === 'orden') void import('./notices')

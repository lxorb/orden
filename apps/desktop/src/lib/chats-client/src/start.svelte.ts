import { registerSidebarPart, untilLoaded } from '@orden/contracts'
import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { hub } from '../../hub/src/api'
import { chatsOn } from '../../gates/src/api'
import { takePresses } from '../../notify/src/api'
import { isDesktop, isMobile, log } from '../../platform/src/api'
import { idHere } from './server'
import { chats } from './store.svelte'
import { unreadIn } from './unread'
import { holdsIn } from './view/here'

const who = () => (chatsOn() ? idHere() : null)
const again = () => chats.start(who()).catch((error: unknown) => log('warn', `chats: ${String(error)}`))
const reached = () => void again().then(() => chats.reconnected())
$effect.root(() => {
  $effect(() => {
    who()
    untrack(() => void again())
  })
  $effect(() => {
    if (isDesktop && chats.ready) untrack(() => void takePresses())
  })
})
registerSidebarPart({
  id: 'chats',
  unreadIn: (root) => (chatsOn() && account.accountId ? unreadIn(chats.list, root, Date.now()) : 0),
  holdsIn: (root) => chatsOn() && !!account.accountId && holdsIn(chats.list, root),
})
account.forgetWithSession((how) => void chats.forget(how === 'deleted'))
hub.on('chat', (frame) => chats.poked(frame.said))
hub.on('chats', () => chats.relisted())
hub.opened(reached)
if (typeof window !== 'undefined') {
  window.addEventListener('online', reached)
  window.addEventListener('focus', () => void again())
}
if (!isMobile && __ORDEN_APP__ === 'orden') void untilLoaded(() => import('./notices'))

import type { TabKindParts } from '@orden/contracts'
import './shell-parts'
export { dndUntil, hush } from './hush.svelte'
export { sendRows } from './send-rows'
export type { ChatEntry } from './shapes'
const hosted = () => (__ORDEN_APP__ === 'orden' ? import('./view/host-here') : Promise.resolve(null))
const elsewhere = (): Promise<never> => Promise.reject(new Error('only the full Orden keeps chats in files'))
export const chatStore = () => import('./store.svelte')
export const chatHosting = () => import('./view/host')
export const chatFiles = () => import('./view/attachments.svelte')
export const chatPlaces = () =>
  __ORDEN_APP__ === 'orden' ? import('./places-here.svelte').then((one) => one.placesHere) : elsewhere()
export const chatOpening = () => hosted().then(() => import('./view/open'))
export const chatsDemo = () => (__ORDEN_APP__ === 'orden' ? hosted().then(() => import('./demo')) : elsewhere())
export const chatDeleting = () => import('./deleting')
export const chatsAskedByNotes = () =>
  __ORDEN_APP__ === 'orden'
    ? Promise.all([import('./deleting'), import('./leaving'), import('./places-here.svelte')])
    : elsewhere()
export const chatsOnAccount = () => import('./account-chats')
export const chatContext = () => (__ORDEN_APP__ === 'orden' ? import('./context') : elsewhere())
export const takeOldShares = async () => (await import('./old-shares')).takeOldShares()
export const wakeChats = () => import('./start.svelte')
export const chatNotices = () => import('./notices')
export const chatsCarried = async (path: string, folder: string) =>
  (await (__ORDEN_APP__ === 'orden' ? import('./leaving') : elsewhere())).chatsCarried(path, folder)
export const loadChatTab = () => hosted().then(() => import('./view/ChatTab.svelte'))
export const loadChatsPanel = () => hosted().then(() => import('./view/ChatsPanel.svelte'))
export const loadBlocked = () => import('./view/Blocked.svelte')
export const loadKept = () => import('./view/Kept.svelte')
export const loadChatLinks = () =>
  __ORDEN_APP__ === 'orden' ? hosted().then(() => import('./view/ChatLinks.svelte')) : elsewhere()
export const chatTabKind: TabKindParts = {
  open: async (path, how) => {
    ;(await chatOpening()).openChat(path, how)
  },
}
export const chatVerbs = () =>
  __ORDEN_APP__ === 'orden' ? hosted().then(() => import('./agent-verbs').then((one) => one.chatVerbs)) : elsewhere()

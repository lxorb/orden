import type { ShareChats } from './share'

export { handedOf, openHanded, watchHanded } from './handed'
export { ChatNav, hostFor, WIDE } from './nav.svelte'
export { watchPhone } from './phone.svelte'
export const loadChatApp = () => import('./ChatApp.svelte')
export const watchOutbox = (chats: ShareChats): void => {
  void import('./share').then((one) => one.watchOutbox(chats))
}

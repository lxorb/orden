import MessageSquare from 'lucide/dist/esm/icons/message-square.mjs'
import MessageSquareOff from 'lucide/dist/esm/icons/message-square-off.mjs'
import { sidebarPart, syncStore } from '@orden/contracts'
import { account, api } from '../../accounts/src/api'
import { chatsIn } from '../../gates/src/api'
import { managesSpace } from '../../sharing/src/api'
import { busy, type MenuEntry } from '../../ui-kit/src/api'

export const chatsHere = (root?: string): boolean => !!root && !!account.accountToken && chatsIn(root)
export const unreadHere = (root?: string): number =>
  root && chatsHere(root) ? (sidebarPart('chats')?.unreadIn?.(root) ?? 0) : 0
const spaceIdOf = (root: string): string | null => syncStore()?.remoteIdFor(root) ?? null
export const turnsChats = (root: string): boolean => !!account.user && !!spaceIdOf(root) && managesSpace(root)
export async function turnChats(root: string, on: boolean): Promise<void> {
  const token = account.token
  const id = spaceIdOf(root)
  if (!token || !id || !turnsChats(root)) return
  const before = account.spaces
  account.spaces = before.map((one) => (one.id === id ? { ...one, chats: on } : one))
  try {
    await api.setSpaceChats(token, id, on)
  } catch {
    if (account.token === token) account.spaces = before
    busy.failed(on ? 'Chats could not be turned on.' : 'Chats could not be turned off.')
    return
  }
  await account.loadSpaces().catch(() => undefined)
}
export const chatsRows = (root: string): MenuEntry[] =>
  turnsChats(root)
    ? [
        {
          label: chatsHere(root) ? 'Turn chats off' : 'Turn chats on',
          icon: chatsHere(root) ? MessageSquareOff : MessageSquare,
          run: () => void turnChats(root, !chatsHere(root)),
        },
      ]
    : []
export const chatsShown = (root: string): boolean =>
  (__ORDEN_APP__ === 'orden' || __ORDEN_APP__ === 'chat') && !!account.user && !!spaceIdOf(root)

import { quietly } from '../../platform/src/api'
import { sidebarPart, syncStore } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { chatsIn } from '../../gates/src/api'
import { managesSpace } from '../../sharing/src/api'
import { busy } from '../../ui-kit/src/api'

export const chatsHere = (root?: string): boolean => !!root && !!account.accountId && chatsIn(root)
export const unreadHere = (root?: string): number =>
  root && chatsHere(root) ? (sidebarPart('chats')?.unreadIn?.(root) ?? 0) : 0
const spaceIdOf = (root: string): string | null => syncStore()?.remoteIdFor(root) ?? null
export const turnsChats = (root: string): boolean => !!account.user && !!spaceIdOf(root) && managesSpace(root)
export async function turnChats(root: string, on: boolean): Promise<void> {
  const { me } = account
  const id = spaceIdOf(root)
  if (!me || !id || !turnsChats(root)) return
  try {
    await account.turnChats(id, on)
  } catch (error: unknown) {
    quietly(error)
    if (me.stands()) busy.failed(on ? 'Chats could not be turned on.' : 'Chats could not be turned off.')
  }
}
export const chatsShown = (root: string): boolean =>
  (__ORDEN_APP__ === 'orden' || __ORDEN_APP__ === 'chat') && !!account.user && !!spaceIdOf(root)

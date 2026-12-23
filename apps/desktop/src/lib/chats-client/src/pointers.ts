import { nameOf, shownName } from '../../platform/src/api'
import { places } from './where'

export function chatName(path: string): string {
  return shownName(nameOf(path))
}
export const readPointer = async (path: string): Promise<string | null> => (await (await places())?.read(path)) ?? null
export const chatsUnder = async (path: string, unread: (path: string) => void): Promise<string[]> =>
  (await (await places())?.under(path, unread)) ?? []
export const pointersLeft = async (unread: (path: string) => void): Promise<readonly string[] | null> =>
  (await places())?.left(unread) ?? null

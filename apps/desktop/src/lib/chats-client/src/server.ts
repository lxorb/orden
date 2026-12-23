import type { Event, Who } from '@orden/chats'
import type { ChatList, Result } from '@orden/chats/wire'
import type { ChatPlaces } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import type { Remote } from './engine'
import { heldFiles } from './held-files.svelte'
import * as http from './http'
import { cacheOf } from './kept-cache'
import { ChatSocket, type Heard, type Live } from './socket'
import { places } from './where'

export type ChatServer = Omit<
  typeof http,
  'makeChat' | 'endChat' | 'moveChat' | 'listReminders' | 'putReminder' | 'dropReminder'
> & {
  live(chat: string, since: () => number, heard: Heard): Promise<Live | null>
}
export interface Grounds {
  readonly server: ChatServer
  readonly me: () => Who | null
  readonly places: () => Promise<ChatPlaces | null>
  readonly cache: typeof cacheOf
}
async function live(chat: string, since: () => number, heard: Heard): Promise<Live | null> {
  const { token } = account
  if (!token) return null
  const { hub, deviceId } = await import('../../hub/src/api')
  const device = hub.device ?? (await deviceId().catch(() => null))
  return new ChatSocket(chat, token, device, since, heard)
}
function me(): Who | null {
  if (account.user) return `user:${account.user.id}`
  return account.guest ? `guest:${account.guest.id}` : null
}
export const onAccount: Grounds = { server: { ...http, live }, me, places, cache: cacheOf }
export const idOf = (who: Who): string => who.slice(who.indexOf(':') + 1)

export function remoteFor({ server, me }: Grounds, id: string, heard: (listed: ChatList) => void): Remote {
  const other = () => {
    const who = me()
    return who !== null && idOf(who) !== id
  }
  const asked = <T>(ask: () => Promise<T | null>): Promise<T | null> => (other() ? Promise.resolve(null) : ask())
  return {
    list: () =>
      asked(async () => {
        const listed = await server.listChats()
        if (listed) heard(listed)
        return listed
      }),
    events: (chat, after) => asked(() => server.eventsOf(chat, after)),
    state: (chat, before) => asked(() => server.stateOf(chat, before)),
    post: async (chat, events) => {
      const whole: Event[] = []
      const refused: Result[] = []
      for (const event of events) {
        const went = await heldFiles.up(event, (hash, bytes) => asked(() => server.putBlob(hash, bytes)))
        if (went) whole.push(event)
        else if (went === false) refused.push({ id: event.id, refused: 'large' })
      }
      const answer = await asked(() =>
        whole.length ? server.sendEvents(chat, whole) : Promise.resolve({ results: [] }),
      )
      return answer && answer !== 'gone' ? { results: [...answer.results, ...refused] } : answer
    },
    read: async (chat, seq, back) => (await asked(() => server.postRead(chat, seq, back)).catch(() => false)) ?? false,
  }
}

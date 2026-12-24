import { type Event, mentionsIn, type Post, type Who } from '@orden/chats'
import { type ChatList, isWho, type Result } from '@orden/chats/wire'
import type { ChatPlaces } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { until } from '../../platform/src/api'
import type { Remote } from './engine'
import { heldFiles } from './held-files.svelte'
import * as http from './http'
import { cacheOf } from './kept-cache'
import { type ChatMember, postIn } from './shapes'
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
  const { signIn } = account
  if (!signIn) return null
  const { hub, deviceId } = await import('../../hub/src/api')
  const device = hub.device ?? (await deviceId().catch(() => null))
  return signIn.lend((token) => new ChatSocket(chat, token, device, since, heard))
}
function me(): Who | null {
  const { who, accountId } = account
  if (accountId !== null) return `user:${accountId}`
  return isWho(who) ? who : null
}
export const onAccount: Grounds = { server: { ...http, live }, me, places, cache: cacheOf }
export const chatsCame = (chats: { readonly ready: boolean; readonly me: Who | null }): Promise<boolean> =>
  until(() => chats.ready || (!chats.me && account.whoIsIn() === null))
export const idOf = (who: Who): string => who.slice(who.indexOf(':') + 1)
export function idHere(): string | null {
  const who = me()
  return who && idOf(who)
}

async function named(event: Event, membersOf: () => Promise<readonly ChatMember[] | null>): Promise<Event | null> {
  const post = postIn(event)
  if (!post?.body.includes('@')) return event
  const members = await membersOf()
  if (!members) return null
  const mentions = mentionsIn(
    post.body,
    members.map((one) => ({ who: one.who, name: one.name ?? '' })),
  )
  const told: Post = { ...post, ...(mentions.length ? { mentions } : {}) }
  return event.kind === 'schedule' ? { ...event, post: told } : told
}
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
      let members: Promise<ChatMember[] | null> | undefined
      const membersOf = () => (members ??= asked(() => server.membersOf(chat).catch(() => [])))
      for (const said of events) {
        const event = await named(said, membersOf)
        if (!event) break
        const went = await heldFiles.up(
          id,
          event,
          (hashes) => asked(() => server.keptBlobs(hashes)),
          (hash, bytes) => asked(() => server.putBlob(hash, bytes)),
        )
        if (went) whole.push(event)
        else if (went === false) refused.push({ id: event.id, refused: 'large' })
      }
      const answer = await asked(() =>
        whole.length ? server.sendEvents(chat, whole) : Promise.resolve({ results: [] }),
      )
      return answer && answer !== 'gone' ? { results: [...answer.results, ...refused] } : answer
    },
    row: (chat, change) => asked(() => server.changeRow(chat, change)),
    read: async (chat, seq, back) => (await asked(() => server.postRead(chat, seq, back)).catch(() => false)) ?? false,
  }
}

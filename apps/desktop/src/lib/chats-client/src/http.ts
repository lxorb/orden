import { chatOf, type Event, type Pointer, type Who } from '@orden/chats'
import {
  chatCategoryOf,
  type ChatCategory,
  chatListOf,
  type ChatList,
  eventOf,
  eventsPageOf,
  type EventsPage,
  isWho,
  messageOf,
  type Results,
  resultsOf,
  statePageOf,
  type StatePage,
} from '@orden/chats/wire'
import { account, ApiError, BASE, goneAlready, request, type SignIn, surely, turnedDown } from '../../accounts/src/api'
import { BYTES_WITHIN, fetchInTime, isRecord, passing } from '../../platform/src/api'
import type { RowChange } from './cache'
import type { ChatMember, Hit, Scheduled } from './shapes'

const chatPath = (chat: string) => `/v2/chats/${encodeURIComponent(chat)}`
interface Asked {
  method?: string
  body?: unknown
}
async function sent(token: SignIn, path: string, asked: Asked): Promise<unknown> {
  if (!asked.method && asked.body === undefined) return await request(path, { token })
  const { deviceHere } = await import('../../hub/src/api')
  return await request(path, { ...asked, token, device: await deviceHere() })
}
async function ask(path: string, options: Asked = {}): Promise<unknown> {
  const token = account.signIn
  if (!token) return null
  const asked = () => sent(token, path, options)
  const again = options.method === 'DELETE' ? async () => (await asked().catch(goneAlready)) ?? undefined : asked
  try {
    return await (options.method ? surely(asked, again) : asked())
  } catch (error) {
    if (error instanceof ApiError && !passing(error.status)) throw error
    return null
  }
}
const answered = async (path: string, options?: Asked) => (await ask(path, options)) !== null
export const listChats = async (): Promise<ChatList | null> => chatListOf(await ask('/v2/chats'))
export async function makeChat(space: string, category: string | null): Promise<Pointer | null> {
  const make = () => ask('/v2/chats', { body: { space, ...(category ? { category } : {}) } })
  return chatOf(JSON.stringify((await make()) ?? (await make())))
}
export const endChat = (token: SignIn, chat: string): Promise<unknown> =>
  sent(token, chatPath(chat), { method: 'DELETE' })
export const moveChat = (chat: string, space: string) => answered(chatPath(chat), { method: 'PATCH', body: { space } })
export async function makeCategory(space: string, name: string): Promise<ChatCategory | null> {
  const made = await ask('/v2/chats/categories', { body: { space, name } })
  return isRecord(made) ? chatCategoryOf(made.category) : null
}
const categoryPath = (id: string) => `/v2/chats/categories/${encodeURIComponent(id)}`
export const changeCategory = (id: string, change: { name?: string; place?: number }) =>
  answered(categoryPath(id), { method: 'PATCH', body: change })
export const dropCategory = (id: string) => answered(categoryPath(id), { method: 'DELETE' })
export async function changeRow(chat: string, change: RowChange['change']): Promise<boolean | null> {
  const path = chatPath(chat)
  try {
    const done =
      'readSeq' in change
        ? answered(`${path}/read`, { body: { seq: change.readSeq, back: change.back } })
        : 'notify' in change
          ? answered(`${path}/me`, { method: 'PUT', body: change })
          : answered(path, { method: 'PATCH', body: change })
    return (await done) || null
  } catch (error) {
    return turnedDown(error) ? false : null
  }
}
export const eventsOf = async (chat: string, after: number): Promise<EventsPage | null> =>
  eventsPageOf(await ask(`${chatPath(chat)}/events?limit=500&after=${String(after)}`))
export async function stateOf(chat: string, before?: number): Promise<StatePage | null> {
  const query = before === undefined ? '' : `?before=${String(before)}`
  return statePageOf(await ask(`${chatPath(chat)}/state${query}`))
}
export async function sendEvents(chat: string, events: readonly Event[]): Promise<Results | 'gone' | null> {
  try {
    return resultsOf(await ask(`${chatPath(chat)}/events`, { body: { events } }))
  } catch (error) {
    return turnedDown(error) ? 'gone' : null
  }
}
export const putBlock = (who: Who) => answered(`/v2/chats/blocks/${encodeURIComponent(who)}`, { method: 'PUT' })
export const dropBlock = (who: Who) => answered(`/v2/chats/blocks/${encodeURIComponent(who)}`, { method: 'DELETE' })
export const sendReport = (chat: string, report: { message?: string; who?: Who; reason: string }) =>
  answered(`${chatPath(chat)}/reports`, { body: report })
const reminderPath = (id: string) => `/v2/chats/reminders/${encodeURIComponent(id)}`
export const listReminders = (): Promise<unknown> => ask('/v2/chats/reminders').catch(() => null)
export const putReminder = (id: string, reminder: unknown): Promise<unknown> =>
  ask(reminderPath(id), { method: 'PUT', body: reminder }).catch(() => null)
export const dropReminder = (id: string): Promise<boolean> =>
  answered(reminderPath(id), { method: 'DELETE' }).catch(() => false)
const ROLES = ['read', 'write', 'owner'] as const
const membersIn = (listed: readonly unknown[]): ChatMember[] =>
  listed.flatMap((one) => {
    if (!isRecord(one) || !isWho(one.who)) return []
    const role = ROLES.find((each) => each === one.role) ?? 'read'
    return [{ who: one.who, name: typeof one.name === 'string' ? one.name : null, role }]
  })
export async function membersOf(chat: string): Promise<ChatMember[] | null> {
  const said = await ask(`${chatPath(chat)}/members`)
  return isRecord(said) && Array.isArray(said.members) ? membersIn(said.members) : null
}
export async function noteReachOf(
  chat: string,
  space: string,
  note: string,
): Promise<{ missing: ChatMember[]; share: boolean } | null> {
  const query = new URLSearchParams({ space, note }).toString()
  const said = await ask(`${chatPath(chat)}/note?${query}`).catch(() => null)
  if (!isRecord(said) || !Array.isArray(said.missing)) return null
  return { missing: membersIn(said.missing), share: said.share === true }
}
export const shareNote = (chat: string, space: string, note: string) =>
  answered(`${chatPath(chat)}/note`, { body: { space, note } }).catch(() => false)
export async function scheduledOf(chat: string): Promise<Scheduled[] | null> {
  const said = await ask(`${chatPath(chat)}/scheduled`)
  if (!isRecord(said) || !Array.isArray(said.scheduled)) return null
  return said.scheduled.flatMap((one): Scheduled[] => {
    if (!isRecord(one) || typeof one.id !== 'string' || typeof one.sendAt !== 'number') return []
    const post = eventOf(one.post)
    return post?.kind === 'post' ? [{ id: one.id, sendAt: one.sendAt, post }] : []
  })
}
export async function searchOnAccount(query: string, chat?: string): Promise<Hit[] | null> {
  const body = { q: query, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }
  const said = await ask(chat ? `${chatPath(chat)}/search` : '/v2/chats/search', { body })
  if (!isRecord(said) || !Array.isArray(said.hits)) return null
  return said.hits.flatMap((one): Hit[] => {
    if (chat) {
      const message = messageOf(one)
      return message ? [{ chat, message }] : []
    }
    const message = isRecord(one) && typeof one.chat === 'string' ? messageOf(one.message) : null
    return message && isRecord(one) ? [{ chat: String(one.chat), message }] : []
  })
}
export async function keptBlobs(hashes: readonly string[]): Promise<ReadonlySet<string> | null> {
  const said = await ask('/v2/blobs/have', { body: { hashes } }).catch(() => ({ kept: [] }))
  return isRecord(said) && Array.isArray(said.kept) ? new Set(said.kept.map(String)) : null
}
export async function putBlob(hash: string, bytes: Uint8Array): Promise<boolean | null> {
  try {
    const response = await account.signIn?.ask((token) => {
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }
      const sent = { method: 'PUT', headers, body: new Uint8Array(bytes) }
      return fetchInTime(`${BASE}/v2/blobs/${hash}`, sent, BYTES_WITHIN)
    })
    if (!response || response.ok) return response?.ok ?? null
    const { status } = response
    return status !== 507 && (status === 401 || passing(status)) ? null : false
  } catch {
    return null
  }
}
export async function fileOf(chat: string, hash: string): Promise<Blob | null> {
  try {
    const picture = await account.signIn?.ask(async (token) => {
      const headers = { authorization: `Bearer ${token}` }
      const response = await fetchInTime(`${BASE}${chatPath(chat)}/files/${hash}`, { headers }, BYTES_WITHIN)
      return response.ok ? await response.blob() : null
    })
    return picture ?? null
  } catch {
    return null
  }
}

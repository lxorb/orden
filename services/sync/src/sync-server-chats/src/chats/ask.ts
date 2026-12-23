import {
  askObject,
  type Env,
  erasedOf,
  inRounds,
  isOneOf,
  named,
  type People,
  under,
} from '../../../sync-server/src/api'
import type { ChatAsk } from './log'
import type { Reached } from './reach'

export const CHAT_AWAY = 'this chat is not answering - try again'
export const NO_SUCH_CHAT = 'no such chat'
export const NOT_THAT = 'that is not what this route reads'
export const ONLY_ACCOUNTS = 'only somebody with an account can do this'
export function asking(reached: Reached, device?: string | null): Record<string, string> {
  return {
    'x-orden-space': reached.space,
    'x-orden-who': reached.id,
    'x-orden-guest': reached.guest ? 'yes' : 'no',
    'x-orden-role': reached.role,
    ...(device ? { 'x-orden-device': device.slice(0, 200) } : {}),
  }
}
export async function askChat(
  env: Env,
  chat: string,
  ask: ChatAsk,
  headers: Record<string, string> = {},
  init: { url?: string; body?: string } = {},
): Promise<Response | null> {
  return await askObject(
    env.CHATS,
    chat,
    () =>
      new Request(init.url ?? `https://chats.invalid/${chat}`, {
        method: init.body === undefined ? 'GET' : 'POST',
        headers: { ...headers, 'x-orden-chat-ask': ask, 'x-orden-chat': chat },
        ...(init.body === undefined ? {} : { body: init.body }),
      }),
  )
}
interface Open {
  chat_id: string
  who: string
}
export async function chatsRevoked(
  env: Env,
  spaceId: string,
  people: People,
  role: 'none' | 'read',
  item = '',
): Promise<void> {
  const { results } = await env.DB.prepare(
    `select s.chat_id, s.who from chat_sockets s join chats c on c.id = s.chat_id
      where s.space_id = ?1 and ${isOneOf('s.who', '?2')} and (?3 = '' or ${under('?1', '?3', 'c.file_id')})`,
  )
    .bind(spaceId, named(people), item)
    .all<Open>()
  await closeChats(env, results, role)
}
export async function chatsMoved(env: Env, chat: string, space: string): Promise<void> {
  await env.DB.prepare('update chats set space_id = ?, file_id = null, category_id = null, place = null where id = ?')
    .bind(space, chat)
    .run()
  const { results } = await env.DB.prepare('select chat_id, who from chat_sockets where chat_id = ?')
    .bind(chat)
    .all<Open>()
  await closeChats(env, results)
}
export async function closeChats(env: Env, open: readonly Open[], role: 'none' | 'read' = 'none'): Promise<void> {
  await inRounds(open, (one) =>
    askChat(env, one.chat_id, 'revoke', { 'x-orden-revoked': one.who, 'x-orden-role': role }),
  )
}
export async function eraseChats(env: Env, chats: readonly string[]): Promise<string[]> {
  return await erasedOf(env.CHATS, chats, (chat) => askChat(env, chat, 'erase'))
}

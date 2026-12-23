import { askObject, chunks, type Env, erasedOf, under } from '../../../sync-server/src/api'
import type { ChatAsk } from './log'
import type { Reached } from './reach'

export const CHAT_AWAY = 'this chat is not answering - try again'
export const NO_SUCH_CHAT = 'no such chat'
export const NOT_THAT = 'that is not what this route reads'
export const ONLY_ACCOUNTS = 'only somebody with an account can do this'
const AT_ONCE = 50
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
async function revoke(env: Env, open: readonly Open[], role: 'none' | 'read'): Promise<void> {
  for (const some of chunks(open, AT_ONCE)) {
    await Promise.all(
      some.map(({ chat_id: chat, who }) =>
        askChat(env, chat, 'revoke', { 'x-orden-revoked': who, 'x-orden-role': role }),
      ),
    )
  }
}
const MOST_OPEN = 200
const MOST_ROUNDS = 20
export async function chatsRevoked(
  env: Env,
  spaceId: string,
  who: string,
  role: 'none' | 'read',
  item = '',
): Promise<void> {
  if (!env.CHATS) return
  let after = ''
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const { results } = await env.DB.prepare(
      `select s.chat_id, s.who from chat_sockets s join chats c on c.id = s.chat_id
        where s.space_id = ?1 and s.who = ?2 and (?3 = '' or ${under('?1', '?3', 'c.file_id')})
          and s.chat_id > ?4
        order by s.chat_id limit ?5`,
    )
      .bind(spaceId, who, item, after, MOST_OPEN)
      .all<Open>()
    await revoke(env, results, role)
    if (results.length < MOST_OPEN) return
    after = results.at(-1)?.chat_id ?? ''
  }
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
export async function closeChats(env: Env, open: readonly Open[]): Promise<void> {
  await revoke(env, open, 'none')
}
export async function eraseChats(env: Env, chats: readonly string[]): Promise<string[]> {
  return await erasedOf(env.CHATS, chats, (chat) => askChat(env, chat, 'erase'))
}

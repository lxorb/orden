import { chatOf, CHAT_EXTENSION } from '@orden/chats'
import { type Env, inRounds, type Note } from '../../../sync-server/src/api'
import { noteText } from '../../../sync-server-engine/src/api'

export async function linkPointer(env: Env, note: Note, content: string): Promise<void> {
  if (!note.path.toLowerCase().endsWith(CHAT_EXTENSION)) return
  const pointer = chatOf(content)
  if (!pointer) return
  await linking(env, pointer.chat, note.space_id, note.id).run()
}
export const linking = (env: Env, chat: string, space: string, to: string): D1PreparedStatement =>
  env.DB.prepare(
    `update or ignore chats set file_id = ?1
      where id = ?2 and space_id = ?3 and (file_id is null or (ended_at is null
        and not exists (select 1 from notes where id = chats.file_id and space_id = ?3 and deleted = 0)))`,
  ).bind(to, chat, space)
export const pointedAgain = (env: Env, space: string): D1PreparedStatement =>
  env.DB.prepare(
    `update or ignore chats set file_id = n.id, ended_at = null
       from notes was cross join notes n
      where chats.space_id = ?1 and was.id = chats.file_id and was.deleted = 1 and was.size > 0
        and n.space_id = ?1 and n.hash = was.hash and n.deleted = 0 and n.path like '%${CHAT_EXTENSION}'`,
  ).bind(space)
export async function pointersIn(env: Env, space: string): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare(
    `select id, hash, size from notes where space_id = ? and deleted = 0 and path like '%${CHAT_EXTENSION}'`,
  )
    .bind(space)
    .all<Pick<Note, 'id' | 'hash' | 'size'>>()
  const read = await inRounds(results, async (note) => {
    const text = await noteText(env, space, note)
    if (!text && note.size) throw new Error(`the words of ${note.id} cannot be read`)
    const pointer = chatOf(text)
    return pointer ? [[pointer.chat, note.id] as const] : []
  })
  return new Map(read.flat())
}

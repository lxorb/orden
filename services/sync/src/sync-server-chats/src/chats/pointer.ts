import { chatOf, CHAT_EXTENSION } from '@orden/chats'
import { type Env, inRounds, type Note } from '../../../sync-server/src/api'
import { noteText } from '../../../sync-server-engine/src/api'

export async function linkPointer(env: Env, note: Note, content: string): Promise<void> {
  if (!note.path.toLowerCase().endsWith(CHAT_EXTENSION)) return
  const pointer = chatOf(content)
  if (!pointer) return
  await linking(env, { chat: pointer.chat, space: note.space_id, file: null }, note.id).run()
}
export const linking = (
  env: Env,
  { chat, space, file }: { chat: string; space: string; file: string | null },
  to: string,
): D1PreparedStatement =>
  env.DB.prepare(
    `update chats set file_id = ?1
      where id = ?2 and space_id = ?3 and file_id is ?4
        and not exists (select 1 from chats where file_id = ?1)`,
  ).bind(to, chat, space, file)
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

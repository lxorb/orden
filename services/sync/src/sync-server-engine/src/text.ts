import { type Env, type Note, note as noted, sha256, versionKey } from '../../sync-server/src/api'

export function noteKey(spaceId: string, noteId: string): string {
  return `spaces/${spaceId}/${noteId}`
}
async function read(env: Env, key: string): Promise<string | null> {
  const object = await env.NOTES.get(key)
  return object ? await object.text() : null
}
export async function noteText(env: Env, spaceId: string, note: Pick<Note, 'id' | 'hash'>): Promise<string> {
  const copy = await read(env, noteKey(spaceId, note.id))
  if (copy !== null && (await sha256(copy)) === note.hash) return copy
  return (await read(env, versionKey(note.hash))) ?? copy ?? ''
}
export async function copyText(env: Env, note: Note, text: string): Promise<void> {
  await env.NOTES.put(noteKey(note.space_id, note.id), text).catch((wrong: unknown) => {
    noted(`note ${note.id}`, wrong, null)
  })
}

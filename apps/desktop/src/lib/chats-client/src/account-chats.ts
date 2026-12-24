import { CHAT_EXTENSION, chatText } from '@orden/chats'
import { account, api, ApiError, surely } from '../../accounts/src/api'
import { isRecord, waited } from '../../platform/src/api'
import { makeChat } from './http'
import type { ChatEntry } from './shapes'
import { chats } from './store.svelte'

const TRIES = 20
const cleaned = (name: string) => name.replace(/[\\/]/g, '-').trim() || 'Chat'
const nth = (name: string, at: number) => (at ? `${name} ${String(at + 1)}` : name)
const taken = (error: unknown): error is ApiError => error instanceof ApiError && error.status === 409
const holds = (error: unknown, text: string) => taken(error) && isRecord(error.body) && error.body.content === text
async function placed(write: (name: string) => Promise<unknown>, named: string): Promise<boolean> {
  const name = cleaned(named)
  for (let at = 0; at < TRIES; at++) {
    try {
      await write(`${nth(name, at)}${CHAT_EXTENSION}`)
      return true
    } catch (error) {
      if (!taken(error)) throw error
    }
  }
  return false
}
async function settled(): Promise<void> {
  chats.relisted()
  await waited()
}
export async function makeIn(space: string, named: string, category: string | null): Promise<string | null> {
  const token = account.signIn
  if (!token) return null
  const pointer = await makeChat(space, category).catch(() => null)
  if (!pointer) return null
  const text = chatText(pointer)
  const made = await placed(
    (path) =>
      surely<unknown>(() => api.createNote(token, space, path, text)).catch((error: unknown) => {
        if (!holds(error, text)) throw error
      }),
    named,
  ).catch(() => false)
  if (made) await settled()
  return made ? pointer.chat : null
}
export async function rename(entry: ChatEntry, named: string): Promise<boolean> {
  const token = account.signIn
  const { file } = entry
  if (!token || !file) return false
  const done = await surely(async () => {
    const { note, content } = await api.readNote(token, file)
    const folder = note.path.slice(0, note.path.lastIndexOf('/') + 1)
    return await placed((name) => api.writeNote(token, note.id, `${folder}${name}`, content, note.version), named)
  }).catch(() => false)
  if (done) await settled()
  return done
}
export async function remove(entry: ChatEntry): Promise<boolean> {
  const token = account.signIn
  if (!token || !entry.file) return false
  const done = await api.deleteNote(token, entry.file, 'person').then(
    () => true,
    () => false,
  )
  if (done) await settled()
  return done
}

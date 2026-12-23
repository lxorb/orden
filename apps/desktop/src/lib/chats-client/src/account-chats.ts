import { CHAT_EXTENSION, chatText } from '@orden/chats'
import { account, api, ApiError } from '../../accounts/src/api'
import { waited } from '../../platform/src/api'
import { makeChat } from './http'
import type { ChatEntry } from './shapes'
import { chats } from './store.svelte'

const TRIES = 20
const cleaned = (name: string) => name.replace(/[\\/]/g, '-').trim() || 'Chat'
const nth = (name: string, at: number) => (at ? `${name} ${String(at + 1)}` : name)
const taken = (error: unknown) => error instanceof ApiError && error.status === 409
async function placed(write: (name: string) => Promise<unknown>, named: string): Promise<boolean> {
  const name = cleaned(named)
  for (let at = 0; at < TRIES; at++) {
    try {
      await write(`${nth(name, at)}${CHAT_EXTENSION}`)
      return true
    } catch (error) {
      if (!taken(error)) return false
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
  const made = await placed((path) => api.createNote(token, space, path, chatText(pointer)), named)
  if (made) await settled()
  return made ? pointer.chat : null
}
export async function rename(entry: ChatEntry, named: string): Promise<boolean> {
  const token = account.signIn
  if (!token || !entry.file) return false
  const held = await api.readNote(token, entry.file).catch(() => null)
  if (!held) return false
  const folder = held.note.path.slice(0, held.note.path.lastIndexOf('/') + 1)
  const done = await placed(
    (name) => api.writeNote(token, held.note.id, `${folder}${name}`, held.content, held.note.version),
    named,
  )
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

import type { Hit } from '../shapes'
import { store } from './source.svelte'

const MOST = 50
export const NO_ANSWER = 'Could not reach the server'
const shown = (found: Hit[]) => found.filter((one) => !one.message.deleted).slice(0, MOST)
export async function messagesFor(words: string, early?: (held: Hit[]) => boolean): Promise<Hit[] | null> {
  const asked = words.trim()
  const chats = store()
  if (!asked || !chats.ready) return []
  const found = await chats.search(asked, undefined, (held) => early?.(shown(held)) ?? true)
  return found && shown(found)
}

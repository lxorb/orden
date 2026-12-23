import type { Who } from '@orden/chats'
import { vi } from 'vitest'
import { MemoryServer } from '../memory-server'
import { ChatPage } from './chat.svelte'
import { useStore } from './source.svelte'

const EMIL: Who = 'user:emil'
export const LUCILE: Who = 'user:lucile'
export async function conversation() {
  const server = new MemoryServer(EMIL)
  const chat = server.add('/spaces/Team/thesis.chat', [
    { who: EMIL, name: 'Emil Vinu', role: 'owner' },
    { who: LUCILE, name: 'Lucile', role: 'write' },
  ])
  server.speak(chat, EMIL, 'Draft of chapter 3 is up')
  server.speak(chat, LUCILE, 'Reading it tonight')
  const store = await server.store()
  useStore(store)
  const page = new ChatPage(chat)
  return vi.waitFor(() => {
    const [mine, theirs] = page.messages
    if (!mine || !theirs || page.members.length < 2) throw new Error('the seeded chat has not come yet')
    return { server, store, page, mine, theirs }
  })
}

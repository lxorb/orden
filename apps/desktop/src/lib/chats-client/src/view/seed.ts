import type { Who } from '@orden/chats'
import { ChatPage } from './chat.svelte'
import { FixtureChats } from './fixture.svelte'
import { useStore } from './source.svelte'

const EMIL: Who = 'user:emil'
export const LUCILE: Who = 'user:lucile'
export function seeded() {
  const store = new FixtureChats(EMIL)
  const chat = store.add('thesis', [
    { who: EMIL, name: 'Emil Vinu', role: 'owner' },
    { who: LUCILE, name: 'Lucile', role: 'write' },
  ])
  store.speak(chat, EMIL, 'Draft of chapter 3 is up')
  store.speak(chat, LUCILE, 'Reading it tonight')
  useStore(store)
  const page = new ChatPage(chat)
  const [mine, theirs] = page.messages
  if (!mine || !theirs) throw new Error('the seeded chat has no message of each')
  return { store, page, mine, theirs }
}

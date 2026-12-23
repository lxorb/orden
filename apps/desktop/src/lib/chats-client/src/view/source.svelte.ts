import { chats, type ChatsStore } from '../store.svelte'

let current = $state.raw<ChatsStore>(chats)
export function store(): ChatsStore {
  return current
}
export function useStore(next: ChatsStore): void {
  current = next
}

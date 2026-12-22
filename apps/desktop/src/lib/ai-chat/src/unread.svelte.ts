import type { SidebarTool } from '@orden/contracts'
import { door } from '@orden/markdown/door'

export const chatsUnread = $state({ any: false })
let kept = false
function keeps(): boolean {
  return kept
}
export function panelKeepsUnread(): void {
  kept = true
}
const threads = door(() => import('./chat/threads'))
export async function lookAtLaunch(spaces: readonly string[]): Promise<void> {
  if (kept || !spaces.length) return
  const { listEveryThread, unreadOf } = await threads()
  const heads = await listEveryThread(spaces).catch(() => [])
  if (!keeps()) chatsUnread.any = unreadOf(heads).size > 0
}
type Store = typeof import('./store/chat.svelte')
let store = $state.raw<Store | null>(null)
const fetched = door(() => import('./store/chat.svelte').then((one) => (store = one)))
function held(): Store | null {
  if (!store) void fetched().catch(() => undefined)
  return store
}
export const archiveTool: SidebarTool = {
  id: 'archive-chat',
  label: 'Archive chat',
  mark: 'M2 3h9v2.2H2zM2.8 5.2v4.8h7.4V5.2M5.3 7h2.4',
  shown: () => {
    const chat = held()?.chat
    return !!chat?.head?.kept && !chat.head.archived && !chat.listing
  },
  run: () => store?.chat.archive(),
}

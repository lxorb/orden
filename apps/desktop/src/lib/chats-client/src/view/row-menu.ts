import Bell from 'lucide/dist/esm/icons/bell.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import { chatLink } from '@orden/chats/links'
import { copyText } from '../../../ui-controls/src/api'
import { DIVIDER, type MenuEntry } from '../../../ui-kit/src/api'
import { host } from './host'
import { bellRows } from '../bell'
import { mayDelete } from '../deleting'
import type { ChatEntry } from '../shapes'
import { chatsView } from './chats-view.svelte'
import { store } from './source.svelte'

export function chatRowMenu(entry: ChatEntry): MenuEntry[] {
  const path = entry.path
  if (!path) return []
  const writable = host().canWrite(path)
  const ring = (notify: ChatEntry['notify'], mutedUntil: number | null) =>
    void store().notifyFor(entry.id, notify, mutedUntil)
  return [
    ...(writable ? [{ label: 'Rename', icon: Pencil, run: () => renaming(entry.id) }] : []),
    {
      label: 'Notifications',
      icon: Bell,
      run: () => undefined,
      more: () => Promise.resolve(bellRows(entry.notify, entry.mutedUntil, entry.members, Date.now(), ring)),
    },
    { label: 'Copy link', icon: Link, run: () => void copyText(chatLink(entry.id)) },
    ...(writable ? [DIVIDER, { label: 'Delete', icon: Trash2, danger: true, run: () => void deleted(path) }] : []),
  ]
}
function renaming(chat: string): void {
  chatsView.naming = null
  chatsView.renaming = chat
}
async function deleted(path: string): Promise<void> {
  if ((await mayDelete([path])) !== false) await host().remove(path)
}
export async function renamed(entry: ChatEntry, typed: string): Promise<void> {
  chatsView.renaming = null
  const name = typed.trim()
  if (entry.path && name && name !== entry.name) await host().rename(entry.path, `${name}.chat`)
}

import Bell from 'lucide/dist/esm/icons/bell.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import { chatLink } from '@orden/chats/links'
import { copyText } from '../../../ui-controls/src/api'
import { busy, DIVIDER, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import { host } from './host'
import { bellRows } from '../bell'
import { mayDelete, mayDeleteChat } from '../deleting'
import type { ChatEntry } from '../shapes'
import { chatsView } from './chats-view.svelte'
import { store } from './source.svelte'

interface Acts {
  writable: boolean
  rename: () => void
  remove: () => void
}
function actsOn(entry: ChatEntry): Acts | null {
  const path = entry.path
  if (path)
    return {
      writable: host().canWrite(path),
      rename: () => renaming(entry.id),
      remove: () => void deleted(path),
    }
  const remote = host().remote
  if (!remote || !entry.file) return null
  return {
    writable: entry.role !== 'read',
    rename: () => void renamedThere(entry),
    remove: () => void removedThere(entry),
  }
}
export function chatRowMenu(entry: ChatEntry): MenuEntry[] {
  const acts = actsOn(entry)
  if (!acts) return []
  const ring = (notify: ChatEntry['notify'], mutedUntil: number | null) =>
    void store().notifyFor(entry.id, notify, mutedUntil)
  return [
    ...(acts.writable ? [{ label: 'Rename', icon: Pencil, run: acts.rename }] : []),
    {
      label: 'Notifications',
      icon: Bell,
      run: () => undefined,
      more: () => Promise.resolve(bellRows(entry.notify, entry.mutedUntil, entry.members, Date.now(), ring)),
    },
    { label: 'Copy link', icon: Link, run: () => void copyText(chatLink(entry.id)) },
    ...(acts.writable ? [DIVIDER, { label: 'Delete', icon: Trash2, danger: true, run: acts.remove }] : []),
  ]
}
function renaming(chat: string): void {
  chatsView.naming = null
  chatsView.renaming = chat
}
async function deleted(path: string): Promise<void> {
  if ((await mayDelete([path])) !== false) await host().remove(path)
}
async function renamedThere(entry: ChatEntry): Promise<void> {
  const name = (await prompt.ask({ title: 'Rename', value: entry.name ?? '', confirmLabel: 'Rename' }))?.trim()
  if (!name || name === entry.name) return
  if (!(await host().remote?.rename(entry, name))) busy.failed(`${entry.name ?? 'The chat'} could not be renamed.`)
}
async function removedThere(entry: ChatEntry): Promise<void> {
  if (!(await mayDeleteChat(entry))) return
  if (!(await host().remote?.remove(entry))) busy.failed(`${entry.name ?? 'The chat'} could not be deleted.`)
}
export async function renamed(entry: ChatEntry, typed: string): Promise<void> {
  chatsView.renaming = null
  const name = typed.trim()
  if (entry.path && name && name !== entry.name) await host().rename(entry.path, `${name}.chat`)
}

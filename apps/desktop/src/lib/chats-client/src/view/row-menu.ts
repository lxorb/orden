import Link from 'lucide/dist/esm/icons/link.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import { chatLink } from '@orden/chats/links'
import { copyText } from '../../../ui-controls/src/api'
import { busy, DIVIDER, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import { host } from './host'
import { notificationsRow } from '../bell'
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
      rename: () => (chatsView.naming = { what: 'chat', id: entry.id, was: entry.name ?? 'The chat' }),
      remove: () => void deleted(entry, path),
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
  return [
    ...(acts.writable ? [{ label: 'Rename', icon: Pencil, run: acts.rename }] : []),
    notificationsRow(entry),
    { label: 'Copy link', icon: Link, run: () => void copyText(chatLink(entry.id)) },
    ...(acts.writable ? [DIVIDER, { label: 'Delete', icon: Trash2, danger: true, run: acts.remove }] : []),
  ]
}
async function deleted(entry: ChatEntry, path: string): Promise<void> {
  if ((await mayDelete([path])) === false) return
  await busy.tried(
    async () => {
      await host().remove(path)
      return true
    },
    `${entry.name ?? 'The chat'} could not be deleted.`,
  )
}
async function renamedThere(entry: ChatEntry): Promise<void> {
  const name = (await prompt.ask('chat', { title: 'Rename', value: entry.name ?? '', confirmLabel: 'Rename' }))?.trim()
  if (!name || name === entry.name) return
  await busy.tried(async () => host().remote?.rename(entry, name), `${entry.name ?? 'The chat'} could not be renamed.`)
}
async function removedThere(entry: ChatEntry): Promise<void> {
  if (!(await mayDeleteChat(entry))) return
  await busy.tried(async () => host().remote?.remove(entry), `${entry.name ?? 'The chat'} could not be deleted.`)
}
export async function renamed(id: string, was: string, name: string): Promise<void> {
  if (!name || name === was) return
  const path = store().entry(id)?.path
  await busy.tried(async () => {
    if (!path) return false
    await host().rename(path, `${name}.chat`)
    return true
  }, `${was} could not be renamed.`)
}

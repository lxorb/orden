import type { ChatCategory } from '@orden/chats/wire'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import Folder from 'lucide/dist/esm/icons/folder.mjs'
import FolderInput from 'lucide/dist/esm/icons/folder-input.mjs'
import FolderOpen from 'lucide/dist/esm/icons/folder-open.mjs'
import MessageSquare from 'lucide/dist/esm/icons/message-square.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
import { Kept } from '../../../platform/src/api'
import { busy, DIVIDER, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import type { ChatEntry } from '../shapes'
import { chatsView } from './chats-view.svelte'
import { host } from './host'
import { makeChat } from './open'
import { store } from './source.svelte'

const FOLDED = 'orden:chat-categories-folded'
const readFolded = (saved: unknown): string[] =>
  Array.isArray(saved) ? saved.filter((one): one is string => typeof one === 'string').slice(-200) : []
class Folding {
  private kept = new Kept(FOLDED, readFolded)
  has(id: string): boolean {
    return this.kept.value.includes(id)
  }
  toggle(id: string): void {
    this.kept.value = this.has(id) ? this.kept.value.filter((one) => one !== id) : [...this.kept.value, id]
    this.kept.write()
  }
}
export const folding = new Folding()
export interface Group {
  category: ChatCategory | null
  chats: ChatEntry[]
}
export function inSpace(categories: readonly ChatCategory[], space: string | null): ChatCategory[] {
  return space === null ? [] : categories.filter((one) => one.space === space).sort((a, b) => a.place - b.place)
}
export function grouped(chats: readonly ChatEntry[], categories: readonly ChatCategory[]): Group[] {
  const known = (id: string) => categories.some((one) => one.id === id)
  return [
    { category: null, chats: chats.filter((one) => !one.category || !known(one.category)) },
    ...categories.map((category) => ({ category, chats: chats.filter((one) => one.category === category.id) })),
  ]
}
export function placeBefore(categories: readonly ChatCategory[], moving: string, before: string | null): number {
  const rest = categories.filter((one) => one.id !== moving)
  const at = before === null ? rest.length : rest.findIndex((one) => one.id === before)
  const after = rest[at]?.place
  const prior = rest[at - 1]?.place
  if (after === undefined) return (prior ?? 0) + 1
  return prior === undefined ? after - 1 : (prior + after) / 2
}
async function makeCategoryThere(): Promise<void> {
  const space = host().makesIn()
  const name = (await prompt.ask({ title: 'New category', placeholder: 'Name' }))?.trim()
  if (space && name && !(await store().makeCategory(space, name))) busy.failed(`${name} could not be made.`)
}
async function renameCategoryThere(category: ChatCategory): Promise<void> {
  const name = (await prompt.ask({ title: 'Rename', value: category.name, confirmLabel: 'Rename' }))?.trim()
  if (name && name !== category.name) await store().changeCategory(category.id, { name })
}
async function makeChatThere(category: string | null): Promise<void> {
  const remote = host().remote
  const space = host().makesIn()
  if (!remote || !space) return
  const name = (await prompt.ask({ title: 'New chat', placeholder: 'Name' }))?.trim()
  if (!name) return
  const chat = await remote.makeIn(space, name)
  if (!chat) {
    busy.failed(`${name} could not be made.`)
    return
  }
  for (let waited = 0; waited < 8000 && !store().entry(chat); waited += 100) {
    await new Promise((done) => setTimeout(done, 100))
  }
  if (category) await store().fileChat(chat, category, null)
  const entry = store().entry(chat)
  if (entry) host().openEntry(entry)
}
function makeCategoryHere(): void {
  if (host().remote) {
    void makeCategoryThere()
    return
  }
  chatsView.naming = null
  chatsView.renaming = null
  chatsView.renamingCategory = null
  chatsView.namingCategory = true
}
export async function namedCategory(space: string | null, typed: string): Promise<void> {
  if (!chatsView.namingCategory) return
  chatsView.namingCategory = false
  const name = typed.trim()
  if (space && name) await store().makeCategory(space, name)
}
export async function renamedCategory(category: ChatCategory, typed: string): Promise<void> {
  if (chatsView.renamingCategory !== category.id) return
  chatsView.renamingCategory = null
  const name = typed.trim()
  if (name && name !== category.name) await store().changeCategory(category.id, { name })
}
export function makeChatIn(category: string | null): void {
  if (host().remote) {
    void makeChatThere(category)
    return
  }
  chatsView.category = category
  void makeChat()
}
export function listMenu(writes: boolean): MenuEntry[] {
  if (!writes) return []
  return [
    { label: 'New chat', icon: MessageSquare, run: () => makeChatIn(null) },
    { label: 'New category', icon: Folder, run: makeCategoryHere },
  ]
}
export function categoryMenu(category: ChatCategory, all: readonly ChatCategory[]): MenuEntry[] {
  const at = all.findIndex((one) => one.id === category.id)
  const move = (before: string | null) =>
    void store().changeCategory(category.id, { place: placeBefore(all, category.id, before) })
  return [
    { label: 'New chat', icon: MessageSquare, run: () => makeChatIn(category.id) },
    {
      label: 'Rename',
      icon: Pencil,
      run: () => {
        if (host().remote) {
          void renameCategoryThere(category)
          return
        }
        chatsView.namingCategory = false
        chatsView.renamingCategory = category.id
      },
    },
    { label: 'Move up', icon: ArrowUp, disabled: at <= 0, run: () => move(all[at - 1]?.id ?? null) },
    { label: 'Move down', icon: ArrowDown, disabled: at >= all.length - 1, run: () => move(all[at + 2]?.id ?? null) },
    DIVIDER,
    { label: 'Delete category', icon: Trash, danger: true, run: () => void store().dropCategory(category.id) },
  ]
}
export function moveRows(entry: ChatEntry, categories: readonly ChatCategory[]): MenuEntry[] {
  return [
    ...categories.map((one) => ({
      label: one.name,
      icon: Folder,
      checked: entry.category === one.id,
      run: () => void store().fileChat(entry.id, one.id, null),
    })),
    ...(entry.category
      ? [DIVIDER, { label: 'No category', icon: FolderOpen, run: () => void store().fileChat(entry.id, null, null) }]
      : []),
  ]
}
export { FolderInput as MOVE_ICON }

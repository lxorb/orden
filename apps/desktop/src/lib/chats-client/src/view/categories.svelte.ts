import type { ChatCategory } from '@orden/chats/wire'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import Folder from 'lucide/dist/esm/icons/folder.mjs'
import FolderInput from 'lucide/dist/esm/icons/folder-input.mjs'
import FolderOpen from 'lucide/dist/esm/icons/folder-open.mjs'
import MessageSquare from 'lucide/dist/esm/icons/message-square.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
import { Kept, until } from '../../../platform/src/api'
import { busy, DIVIDER, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import type { ChatEntry } from '../shapes'
import { chatsView, type Naming } from './chats-view.svelte'
import { host } from './host'
import { makeChat, nameNewChat } from './open'
import { renamed } from './row-menu'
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
    this.kept.change((folded) => (folded.includes(id) ? folded.filter((one) => one !== id) : [...folded, id]))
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
async function makeCategory(space: string | null, name = ''): Promise<void> {
  if (name) await busy.tried(async () => space && store().makeCategory(space, name), `${name} could not be made.`)
}
async function renameCategory(id: string, was: string, name = ''): Promise<void> {
  if (!name || name === was) return
  const there = store().categories.some((one) => one.id === id)
  await busy.tried(async () => there && store().changeCategory(id, { name }), `${was} could not be renamed.`)
}
export async function named(asked: Naming | null, typed: string): Promise<void> {
  if (!asked || chatsView.naming !== asked) return
  chatsView.naming = null
  const name = typed.trim()
  switch (asked.what) {
    case 'new chat':
      return makeChat(asked.folder, name, asked.category)
    case 'new category':
      return makeCategory(asked.space, name)
    case 'chat':
      return renamed(asked.id, asked.was, name)
    case 'category':
      return renameCategory(asked.id, asked.was, name)
  }
}
async function makeChatThere(category: string | null): Promise<void> {
  const remote = host().remote
  const space = host().makesIn()
  if (!remote || !space) return
  const name = (await prompt.ask('chat', { title: 'New chat', placeholder: 'Name', confirmLabel: 'Create' }))?.trim()
  if (!name) return
  await busy.run('Saving', async () => {
    const chat = await busy.tried(() => remote.makeIn(space, name, category), `${name} could not be made.`)
    if (!chat) return
    await until(() => store().entry(chat) !== null)
    await store().madeFor(chat, category)
    const entry = store().entry(chat)
    if (entry) host().openEntry(entry)
  })
}
function startCategory(space: string | null): void {
  if (!host().remote) chatsView.naming = { what: 'new category', space }
  else
    void prompt
      .ask('chat', { title: 'New category', placeholder: 'Name', confirmLabel: 'Create' })
      .then((typed) => makeCategory(space, typed?.trim()))
}
function startRename({ id, name }: ChatCategory): void {
  if (!host().remote) chatsView.naming = { what: 'category', id, was: name }
  else
    void prompt
      .ask('chat', { title: 'Rename', value: name, confirmLabel: 'Rename' })
      .then((typed) => renameCategory(id, name, typed?.trim()))
}
export function makeChatIn(category: string | null): void {
  if (host().remote) void makeChatThere(category)
  else nameNewChat(category)
}
export function listMenu(space: string | null): MenuEntry[] {
  return [
    { label: 'New chat', icon: MessageSquare, run: () => makeChatIn(null) },
    { label: 'New category', icon: Folder, run: () => startCategory(space) },
  ]
}
export function placed(id: string, all: readonly ChatCategory[], before: string | null): void {
  const place = placeBefore(all, id, before)
  void busy.tried(() => store().changeCategory(id, { place }), 'Not done')
}
function categoryGone({ id, name }: ChatCategory): void {
  void busy.tried(() => store().dropCategory(id), `${name} could not be deleted.`)
}
export function categoryMenu(category: ChatCategory, all: readonly ChatCategory[]): MenuEntry[] {
  const at = all.findIndex((one) => one.id === category.id)
  const move = (before: string | null) => placed(category.id, all, before)
  return [
    { label: 'New chat', icon: MessageSquare, run: () => makeChatIn(category.id) },
    { label: 'Rename', icon: Pencil, run: () => startRename(category) },
    { label: 'Move up', icon: ArrowUp, disabled: at <= 0, run: () => move(all[at - 1]?.id ?? null) },
    { label: 'Move down', icon: ArrowDown, disabled: at >= all.length - 1, run: () => move(all[at + 2]?.id ?? null) },
    DIVIDER,
    { label: 'Delete category', icon: Trash, danger: true, run: () => categoryGone(category) },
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

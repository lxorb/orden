import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import Archive from 'lucide/dist/esm/icons/archive.mjs'
import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
import Bell from 'lucide/dist/esm/icons/bell.mjs'
import FileDown from 'lucide/dist/esm/icons/file-down.mjs'
import GitBranch from 'lucide/dist/esm/icons/git-branch.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Pin from 'lucide/dist/esm/icons/pin.mjs'
import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import type { ThreadHead } from '../../ai-providers/src/api'
import { hear, longPress, menu, type MenuEntry, together } from '../../ui-kit/src/api'
import { chat, chatToTab, following, toggleFollow } from './chat-parts'

function chatMenu(head: Pick<ThreadHead, 'id' | 'title' | 'pinned' | 'archived'>): MenuEntry[] {
  const { id, pinned, archived } = head
  const isListed = chat.heads.some((one) => one.id === id)
  const isThisTab = chat.host !== 'side' && chat.head?.id === id
  return [
    { label: 'Rename', icon: Pencil, asks: true, run: () => void chat.rename(undefined, id) },
    ...(isListed
      ? [{ label: pinned ? 'Unpin' : 'Pin', icon: pinned ? PinOff : Pin, run: () => void chat.pin(id, !pinned) }]
      : []),
    { label: 'Follow', icon: Bell, checked: following(head), run: () => toggleFollow(head) },
    {
      label: 'Branch',
      icon: GitBranch,
      disabled: chat.answers(head),
      run: () => void chat.branch(undefined, undefined, id),
    },
    { label: 'Save as a note', icon: FileDown, run: () => void chat.exportThread(id) },
    ...(isThisTab ? [] : [{ label: 'Open in new tab', icon: AppWindow, run: () => chatToTab(head) }]),
    {
      label: archived ? 'Unarchive' : 'Archive',
      icon: archived ? ArchiveRestore : Archive,
      run: () => void chat.archive(id, !archived),
    },
    { label: 'Delete', icon: Trash2, danger: true, run: () => void chat.remove(id) },
  ]
}
export function showChatMenu(event: MouseEvent, id: string, isHeld = false): void {
  const open = chat.head?.id === id ? chat.head : undefined
  const head = chat.every.find((one) => one.id === id) ?? open
  if (head) menu.show('chat', event, chatMenu(head), isHeld ? { title: head.title || 'Untitled' } : {})
}
export const hasChatMenu = (id: () => string) => (node: HTMLElement) => {
  const held = longPress(node, (event) => showChatMenu(event, id(), true))
  return together(hear(node, { contextmenu: (event) => showChatMenu(event, id()) }), () => held.destroy())
}

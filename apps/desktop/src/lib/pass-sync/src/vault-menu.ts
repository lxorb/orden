import type { Folder, Vault } from '@orden/pass/types'
import FolderInput from 'lucide/dist/esm/icons/folder-input.mjs'
import FolderPlus from 'lucide/dist/esm/icons/folder-plus.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Share from 'lucide/dist/esm/icons/share.mjs'
import Sticker from 'lucide/dist/esm/icons/sticker.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import Users from 'lucide/dist/esm/icons/users.mjs'
import { iconChoice } from '../../icon-picker/src/api'
import { DIVIDER, type MenuEntry, prompt } from '../../ui-kit/src/api'
import { newId } from './rows'
import { pass } from './store.svelte'
import type { PassUi } from './ui.svelte'

async function newFolder(vault: Vault, parent: string | null): Promise<void> {
  const name = await prompt.ask({ until: pass.opened, title: 'New folder', confirmLabel: 'Create' })
  if (!name) return
  const folder: Folder = { id: newId(), name, parent }
  await pass.updateVault(vault.id, { folders: [...vault.folders, folder] })
}
async function moveAll(ui: PassUi, vault: Vault): Promise<void> {
  const others = pass.vaults.filter((one) => one.id !== vault.id)
  const to = await prompt.choose({
    until: pass.opened,
    title: 'Move all items to',
    options: others.map((one) => ({ id: one.id, label: one.name })),
  })
  if (!to) return
  await pass.moveAll(vault.id, to)
  await ui.choose({ kind: 'vault', vault: to, folder: null })
}
async function deleteVault(ui: PassUi, vault: Vault): Promise<void> {
  const sure = await prompt.confirm({
    until: pass.opened,
    title: `Delete ${vault.name}?`,
    detail: 'Every item in it is deleted for good.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (!sure) return
  await pass.deleteVault(vault.id)
  await ui.choose({ kind: 'all' })
}
export function vaultEntries(ui: PassUi, vault: Vault): MenuEntry[] {
  const share = () => (ui.sheet = { kind: 'share', vault: vault.id })
  return [
    { label: 'Edit vault', icon: Pencil, run: () => (ui.sheet = { kind: 'vault', vault: vault.id }) },
    { label: 'Share', icon: Share, run: share },
    { label: 'Manage access', icon: Users, run: share },
    { label: 'New folder', icon: FolderPlus, run: () => void newFolder(vault, null) },
    {
      label: 'Move all items',
      icon: FolderInput,
      disabled: pass.vaults.length < 2,
      run: () => void moveAll(ui, vault),
    },
    DIVIDER,
    {
      label: 'Delete vault',
      icon: Trash2,
      danger: true,
      disabled: pass.vaults.length < 2,
      run: () => void deleteVault(ui, vault),
    },
  ]
}
function inside(folders: readonly Folder[], root: string): Set<string> {
  const found = new Set([root])
  let grew = true
  while (grew) {
    grew = false
    for (const one of folders) {
      if (one.parent !== null && found.has(one.parent) && !found.has(one.id)) {
        found.add(one.id)
        grew = true
      }
    }
  }
  return found
}
async function renameFolder(vault: Vault, folder: Folder): Promise<void> {
  const name = await prompt.ask({
    until: pass.opened,
    title: 'Rename folder',
    value: folder.name,
    confirmLabel: 'Rename',
  })
  if (!name || name === folder.name) return
  await pass.updateVault(vault.id, {
    folders: vault.folders.map((one) => (one.id === folder.id ? { ...one, name } : one)),
  })
}
async function deleteFolder(ui: PassUi, vault: Vault, folder: Folder): Promise<void> {
  const sure = await prompt.confirm({
    until: pass.opened,
    title: `Delete ${folder.name}?`,
    detail: 'Its items stay in the vault.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (!sure) return
  const gone = inside(vault.folders, folder.id)
  const items = pass.items
    .filter((one) => one.vault === vault.id && one.folder !== null && gone.has(one.folder))
    .map((one) => one.id)
  await pass.move(items, vault.id, null)
  await pass.updateVault(vault.id, { folders: vault.folders.filter((one) => !gone.has(one.id)) })
  await ui.choose({ kind: 'vault', vault: vault.id, folder: null })
}
function chooseFolderIcon(vault: Vault, folder: Folder): void {
  iconChoice.pass(folder.mark ?? null, (mark) => {
    const now = pass.vaults.find((one) => one.id === vault.id)
    if (!now?.folders.some((one) => one.id === folder.id)) return
    const folders = now.folders.map((one) => (one.id === folder.id ? { ...one, mark: mark ?? undefined } : one))
    void pass.updateVault(vault.id, { folders })
  })
}
export function folderEntries(ui: PassUi, vault: Vault, folder: Folder): MenuEntry[] {
  return [
    { label: 'Rename', icon: Pencil, run: () => void renameFolder(vault, folder) },
    { label: 'Choose an icon', icon: Sticker, run: () => chooseFolderIcon(vault, folder) },
    { label: 'New folder', icon: FolderPlus, run: () => void newFolder(vault, folder.id) },
    DIVIDER,
    { label: 'Delete folder', icon: Trash2, danger: true, run: () => void deleteFolder(ui, vault, folder) },
  ]
}

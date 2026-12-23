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
import { subtreeOf } from './list'
import { newId } from './rows'
import { mayEdit, mayManage } from './share-rules'
import { pass } from './store.svelte'
import type { PassUi } from './ui.svelte'

async function newFolder(vault: Vault, parent: string | null): Promise<void> {
  const name = await prompt.ask({ until: pass.opened, title: 'New folder', confirmLabel: 'Create' })
  if (!name) return
  const folder: Folder = { id: newId(), name, parent }
  await pass.changeFolders(vault.id, (folders) => [...folders, folder])
}
const othersThan = (vault: Vault) => pass.vaults.filter((one) => one.id !== vault.id && mayEdit(one))
async function moveAll(ui: PassUi, vault: Vault): Promise<void> {
  const to = await prompt.choose({
    until: pass.opened,
    title: 'Move all items to',
    options: othersThan(vault).map((one) => ({ id: one.id, label: one.name })),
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
  const disabled = !mayManage(vault)
  return [
    { label: 'Edit vault', icon: Pencil, disabled, run: () => (ui.sheet = { kind: 'vault', vault: vault.id }) },
    { label: 'Share', icon: Share, run: share },
    { label: 'Manage access', icon: Users, run: share },
    { label: 'New folder', icon: FolderPlus, disabled, run: () => void newFolder(vault, null) },
    {
      label: 'Move all items',
      icon: FolderInput,
      disabled: !mayEdit(vault) || othersThan(vault).length === 0,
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
function changeFolder(vault: Vault, folder: Folder, change: Partial<Folder>): Promise<void> {
  return pass.changeFolders(vault.id, (folders) =>
    folders.map((one) => (one.id === folder.id ? { ...one, ...change } : one)),
  )
}
async function renameFolder(vault: Vault, folder: Folder): Promise<void> {
  const name = await prompt.ask({
    until: pass.opened,
    title: 'Rename folder',
    value: folder.name,
    confirmLabel: 'Rename',
  })
  if (!name || name === folder.name) return
  await changeFolder(vault, folder, { name })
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
  const now = pass.vaults.find((one) => one.id === vault.id)
  const gone = subtreeOf(now?.folders ?? [], folder.id)
  const items = pass.items
    .filter((one) => one.vault === vault.id && one.folder !== null && gone.has(one.folder))
    .map((one) => one.id)
  await pass.move(items, vault.id, null)
  await pass.changeFolders(vault.id, (folders) => folders.filter((one) => !gone.has(one.id)))
  await ui.choose({ kind: 'vault', vault: vault.id, folder: null })
}
function chooseFolderIcon(vault: Vault, folder: Folder): void {
  iconChoice.pass(folder.mark ?? null, (mark) => {
    void changeFolder(vault, folder, { mark: mark ?? undefined })
  })
}
export function folderEntries(ui: PassUi, vault: Vault, folder: Folder): MenuEntry[] {
  const disabled = !mayManage(vault)
  return [
    { label: 'Rename', icon: Pencil, disabled, run: () => void renameFolder(vault, folder) },
    { label: 'Choose an icon', icon: Sticker, disabled, run: () => chooseFolderIcon(vault, folder) },
    { label: 'New folder', icon: FolderPlus, disabled, run: () => void newFolder(vault, folder.id) },
    DIVIDER,
    { label: 'Delete folder', icon: Trash2, danger: true, disabled, run: () => void deleteFolder(ui, vault, folder) },
  ]
}

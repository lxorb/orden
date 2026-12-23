import FileText from 'lucide/dist/esm/icons/file-text.mjs'
import { bodyFor } from '@orden/markdown/note-name'
import { type Entry, sayNotice } from '@orden/contracts'
import { protection } from '../../protect/src/api'
import { fillTemplate, withoutTemplateKeys } from '@orden/bases'
import { NO_TEMPLATE } from '@orden/bases/agent'
import { menu } from '../../ui-kit/src/api'
import { rows } from '../../rows/src/api'
import {
  folderOf,
  insideSpace,
  relativeTo,
  samePath,
  shownName,
  within,
  joinPath,
  vaultTemplates,
  asked,
} from '../../platform/src/api'
import { notices, workspace } from '../../workspace/src/api'
import { writeNewNote } from '../../file-writes/src/api'
import { clockHere } from './days'

export const templatesFolder = async (root: string): Promise<string> => (await vaultTemplates(root)) || 'Templates'
export async function templates(): Promise<Entry[]> {
  const root = workspace.activeSpace?.root
  if (root === undefined) return []
  const folder = joinPath(root, await templatesFolder(root))
  return workspace.notes
    .filter((one) => /\.md$/i.test(one.name) && within(folder, one.path, root) !== null && !protection.locked(one.path))
    .sort((a, b) => a.name.localeCompare(b.name))
}
export function templatePath(link: string, space = workspace.activeSpace): string | null {
  if (!space) return null
  const root = space.root
  const wanted = link
    .replace(/^\[\[|\]\]$/g, '')
    .split('|')[0]
    ?.trim()
    .replace(/\.md$/i, '')
    .toLowerCase()
  if (!wanted) return null
  const notes = samePath(root, workspace.activeSpace?.root)
    ? workspace.notes.map((one) => ({ relative: relativeTo(root, one.path), name: one.name }))
    : rows
        .of(root)
        .filter((row) => row.kind === 'note')
        .map((row) => ({ relative: row.path, name: `${row.file.basename}.md` }))
  const byPath = notes.find((one) => one.relative.replace(/\.md$/i, '').toLowerCase() === wanted)
  const byName = notes.find((one) => one.name.replace(/\.md$/i, '').toLowerCase() === wanted)
  const found = byPath ?? byName
  return found ? insideSpace(root, found.relative) : null
}
export async function templateWords(path: string | null, title: string): Promise<string | null> {
  if (path !== null && protection.locked(path)) return ''
  const text = path === null ? null : await workspace.noteText(path)
  if (text !== null) return bodyFor(title, withoutTemplateKeys(fillTemplate(text, { title, ...clockHere() })))
  if (path === null || !(await (await notices()).unread.there(path))) sayNotice(NO_TEMPLATE)
  return null
}
export async function pickTemplate(): Promise<void> {
  const space = workspace.activeSpace
  if (!space) return
  const found = await templates()
  if (!found.length) return
  const active = workspace.active?.path ?? null
  const dir = active && within(space.root, active, space.root) !== null ? folderOf(active) : space.root
  const make = async (template: string) => {
    const name = await workspace.freeNameOnDisk(dir, 'Untitled.md')
    const words = await templateWords(template, shownName(name))
    if (words === null) return
    const path = await asked(() => writeNewNote(joinPath(dir, name), words))
    if (path === null) return
    await workspace.loadTree()
    await workspace.fileCame(path, 'file')
    await workspace.open(path)
  }
  const at = new MouseEvent('contextmenu', {
    clientX: window.innerWidth / 2,
    clientY: window.innerHeight / 3,
  })
  menu.show(
    at,
    found.map((one) => ({ label: shownName(one.name), icon: FileText, run: () => void make(one.path) })),
    { title: 'New note from template' },
  )
}

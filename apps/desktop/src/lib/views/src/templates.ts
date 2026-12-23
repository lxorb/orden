import FileText from 'lucide/dist/esm/icons/file-text.mjs'
import { bodyFor } from '@orden/markdown/note-name'
import { sayNotice } from '@orden/contracts'
import { protection } from '../../protect/src/api'
import { fillTemplate, withoutTemplateKeys } from '@orden/bases'
import { NO_TEMPLATE } from '@orden/bases/agent'
import { menu } from '../../ui-kit/src/api'
import { rows } from '../../rows/src/api'
import {
  folderOf,
  insideSpace,
  nameOf,
  relativeTo,
  spaceHolding,
  until,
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
type Home = { root: string } | null
export const homeOf = (file: string | null): Home =>
  (file === null ? null : spaceHolding(workspace.spaces, file)) ?? workspace.activeSpace
async function notesIn(root: string): Promise<{ path: string; relative: string; name: string }[]> {
  if (samePath(root, workspace.activeSpace?.root))
    return workspace.notes.map(({ path, name }) => ({ path, relative: relativeTo(root, path), name }))
  await until(() => rows.ready)
  return rows
    .of(root)
    .filter((row) => row.kind === 'note')
    .map((row) => ({ path: insideSpace(root, row.path), relative: row.path, name: row.file.name }))
}
const unended = (name: string): string => name.replace(/\.md$/i, '')
export async function templates(home: Home = workspace.activeSpace) {
  if (!home) return []
  const folder = joinPath(home.root, await templatesFolder(home.root))
  return (await notesIn(home.root))
    .filter(
      (one) => /\.md$/i.test(one.name) && within(folder, one.path, home.root) !== null && !protection.locked(one.path),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((one) => ({ ...one, link: `[[${unended(one.relative)}]]` }))
}
export async function templatePath(link: string, home: Home): Promise<string | null> {
  const wanted = unended(
    link
      .replace(/^\[\[|\]\]$/g, '')
      .split('|')[0]
      ?.trim() ?? '',
  ).toLowerCase()
  if (!home || !wanted) return null
  const notes = await notesIn(home.root)
  const called = (part: 'relative' | 'name') => notes.find((one) => unended(one[part]).toLowerCase() === wanted)
  return (called('relative') ?? called('name'))?.path ?? null
}
export async function templateWords(path: string | null, title: string): Promise<string | null> {
  if (path !== null && protection.locked(path)) {
    sayNotice(`${shownName(nameOf(path))} is protected`)
    return null
  }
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
    await workspace.fileCame(path, 'file', null)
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

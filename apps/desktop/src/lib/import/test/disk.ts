import type { Entry } from '@orden/contracts'
import { vi } from 'vitest'
import { webInvoke } from '../../web-backend/src/api'
import { saved } from '../../../../test/look'

type Command = (command: string, args?: Record<string, unknown>) => Promise<unknown>
export const disk = {
  before: (_command: string, _args: Record<string, unknown>): unknown => undefined,
  there: (path: string) => webInvoke<boolean>('path_exists', { path }),
  invoke: (async (command, args = {}) => (await disk.before(command, args)) ?? webInvoke(command, args)) as Command,
}
export const put = (path: string, text: string) => saved(webInvoke, path, text)
export const words = (path: string) => webInvoke<string>('read_note', { path })
export async function under(root: string): Promise<string[]> {
  const options = { every: true, papers: true, showHidden: true }
  const inside = (one: Entry): string[] => (one.is_dir ? one.children.flatMap(inside) : [one.path])
  return inside(await webInvoke<Entry>('read_tree', { root, options })).sort()
}
export async function emptied(): Promise<void> {
  disk.before = () => undefined
  await new Promise((done) => (indexedDB.deleteDatabase('orden').onsuccess = done))
}
const recorded: unknown[] = []
const came: string[] = []
const listed = async (root: string) => (await under(root)).map((path) => ({ path, name: path.split('/').pop() ?? '' }))
export const desk = {
  recorded,
  came,
  opened: [] as string[],
  closed: [] as string[],
  spaces: [] as { id: string; name: string; root: string }[],
  activeSpaceId: null as string | null,
  files: [] as { path: string; name: string }[],
  get notes() {
    return desk.files.filter((one) => one.name.endsWith('.md'))
  },
  get activeSpace() {
    return desk.spaces.find((one) => one.id === desk.activeSpaceId) ?? null
  },
  undone: { record: (...steps: unknown[]) => void recorded.push(...steps) },
  freeNameOnDisk: async (dir: string, wanted: string) => {
    for (let at = 1; ; at += 1) {
      const name = at === 1 ? wanted : `${wanted} ${at}`
      if (!(await webInvoke('path_exists', { path: `${dir}/${name}` }))) return name
    }
  },
  fileCame: async (path: string, kind: string) => void came.push(`${kind} ${path}`),
  pageNoteForPdf: vi.fn(() => Promise.resolve(null)),
  loadTree: async () => {
    desk.files = desk.activeSpace ? await listed(desk.activeSpace.root) : []
  },
  adoptSpace: async (name: string) => {
    desk.spaces.push({ id: name, name, root: `/${name}` })
    desk.activeSpaceId = name
    return `/${name}`
  },
  addSpace: async (name: string, from: string, refuse: (error: unknown) => null) => {
    const made = await disk.invoke('rename_space', { from, name }).catch(refuse)
    if (!made) return
    const { name: given, path } = made as { name: string; path: string }
    const space = { id: given, name: given, root: path }
    desk.spaces.push(space)
    await desk.showSpace(space.id)
    return space
  },
  sets: { carry: () => void desk.tabIn.push(desk.activeSpaceId) },
  tabIn: [] as (string | null)[],
  panes: { focusedId: 'pane' },
  activate: () => undefined,
  showSpace: async (id: string) => {
    desk.activeSpaceId = id
    await desk.loadTree()
  },
  tabs: [] as { id: string }[],
  openUnsaved: (kind: string, doc: string, name: string) => {
    const tab = { id: `tab-${kind}`, kind, doc, name, note: { replace: () => undefined } }
    desk.tabs = [tab]
    return tab
  },
  close: (id: string) => void desk.closed.push(id),
  openEntry: async (path: string) => void desk.opened.push(path),
  showPanel: () => undefined,
}

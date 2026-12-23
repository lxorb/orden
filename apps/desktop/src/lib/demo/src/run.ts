import { webPages } from '@orden/contracts'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { CanvasStore } from '../../canvas/src/api'
import { rooms } from '../../collab/src/api'
import { writeBytes } from '../../file-writes/src/api'
import { invoke, samePath } from '../../platform/src/api'
import { originsAt } from '../../showcase/src/api'
import { type Tab, workspace } from '../../workspace/src/api'
import { holdDatabases } from './held'
import { scheme, until } from './kit'
import { cardsOf, LINES, TEAM } from './scenes'
import { BASE, CANVAS, LAUNCH, NEIGHBOURS, NOTES, PAGE, PAGE_TITLE, PICTURES, PLAN, ROOT, SPACE, SPEC } from './space'

const at = (path: string) => `${ROOT}/${path}`
const FOLDERS = ['Research', 'Design', LAUNCH]
export async function seed(): Promise<void> {
  holdDatabases(window)
  for (const { name, notes } of NEIGHBOURS) {
    await invoke('create_space', { name })
    for (const [path, content] of Object.entries(notes))
      await invoke('write_note', { path: `/${name}/${path}`, content })
  }
  await invoke('create_space', { name: SPACE })
  for (const folder of FOLDERS) await invoke('create_folder', { path: at(folder) })
  for (const [path, content] of Object.entries(NOTES)) await invoke('write_note', { path: at(path), content })
  await invoke('write_note', {
    path: at(CANVAS),
    content: writeCanvas({ ...emptyCanvas(), nodes: cardsOf(location.origin), edges: [...LINES] }),
  })
  const spec = await fetch(`${BASE}demo/spec.pdf`)
  await writeBytes(at(SPEC), new Uint8Array(await spec.arrayBuffer()))
  for (const path of PICTURES) {
    const drawn = await fetch(`${BASE}demo/${path.slice(path.lastIndexOf('/') + 1)}`)
    await writeBytes(at(path), new Uint8Array(await drawn.arrayBuffer()))
  }
}
export interface Stage {
  canvas: Tab
  page: Tab | null
}
async function staged(): Promise<Stage> {
  await until(() => workspace.restored && workspace.spaces.some((one) => samePath(one.root, ROOT)))
  for (const { name, notes } of NEIGHBOURS) {
    const other = workspace.spaces.find((one) => samePath(one.root, `/${name}`))
    if (!other) continue
    if (workspace.activeSpaceId !== other.id) await workspace.showSpace(other.id)
    for (const path of Object.keys(notes)) await workspace.open(`/${name}/${path}`)
  }
  const space = workspace.spaces.find((one) => samePath(one.root, ROOT))
  if (space && workspace.activeSpaceId !== space.id) await workspace.showSpace(space.id)
  const canvasPath = at(CANVAS)
  await workspace.open(at(PLAN), { activate: false })
  const pageId = workspace.openPage(location.origin + PAGE)
  await workspace.openCanvas(canvasPath)
  const canvas = await until(() => workspace.tabs.find((one) => samePath(one.path, canvasPath)))
  const plan = await until(() => workspace.tabs.find((one) => samePath(one.path, at(PLAN))))
  const page = workspace.tabs.find((one) => one.id === pageId) ?? null
  if (page) {
    page.note.name = PAGE_TITLE
    webPages().named(page.id, location.origin + PAGE, PAGE_TITLE)
  }
  workspace.activate(canvas.id)
  const ours = new Set([canvas.id, plan.id, page?.id])
  workspace.closeEach(
    workspace.tabs.filter((one) => one.path?.startsWith(`${ROOT}/`) && !ours.has(one.id)).map((one) => one.id),
  )
  await until(() => CanvasStore.drawing(canvas.note, workspace.tabs))
  const people = (who: readonly number[]) => ({
    people: who.map((one) => ({
      key: `demo-${one}`,
      name: TEAM[one]?.name ?? '',
      face: null,
      fill: TEAM[one]?.[scheme()] ?? '',
    })),
    mine: 0,
  })
  rooms.heard(canvas.note.key, 3, people([0, 1, 2]))
  rooms.heard(plan.note.key, 2, people([0, 1]))
  if (page) rooms.heard(page.note.key, 1, people([2]))
  return { canvas, page }
}
export async function play(): Promise<void> {
  const stage = await staged()
  await (await import('./loop')).loop(stage, originsAt(location).site)
}

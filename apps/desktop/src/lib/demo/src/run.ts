import { mustTake, webPages, untilLoaded } from '@orden/contracts'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { CanvasStore } from '../../canvas/src/api'
import { rooms } from '../../collab/src/api'
import { writeBytesIfAbsent } from '../../file-writes/src/api'
import { invoke, samePath } from '../../platform/src/api'
import { originsAt } from '../../showcase/src/api'
import { type Tab, workspace } from '../../workspace/src/api'
import { holdDatabases } from './held'
import { front, scheme, tabAt, until } from './kit'
import { cardsOf, LINES, TEAM } from './scenes'
import { BASE, CANVAS, LAUNCH, NEIGHBOURS, NOTES, PAGE, PAGE_TITLE, PICTURES, PLAN, ROOT, SPACE, SPEC } from './space'

const at = (path: string) => `${ROOT}/${path}`
async function shipped(from: string, path: string) {
  const file = await fetch(`${BASE}demo/${from}`)
  await writeBytesIfAbsent(at(path), new Uint8Array(await file.arrayBuffer()))
}
const noted = async (path: string, content: string) =>
  mustTake(path, await invoke('write_note', { path, content, was: 'none' }))
export async function seed(): Promise<void> {
  holdDatabases(window)
  for (const { name, notes } of NEIGHBOURS) {
    await invoke('create_space', { name })
    for (const [path, content] of Object.entries(notes)) await noted(`/${name}/${path}`, content)
  }
  await invoke('create_space', { name: SPACE })
  for (const folder of ['Research', 'Design', LAUNCH]) await invoke('create_folder', { path: at(folder) })
  const canvas = writeCanvas({ ...emptyCanvas(), nodes: cardsOf(location.origin), edges: [...LINES] })
  for (const [path, content] of Object.entries({ ...NOTES, [CANVAS]: canvas })) await noted(at(path), content)
  await shipped('spec.pdf', SPEC)
  for (const path of PICTURES) await shipped(path.slice(path.lastIndexOf('/') + 1), path)
}
export interface Stage {
  canvas: Tab
  page: Tab | null
}
async function enter(root: string) {
  const space = await until(() => workspace.spaces.find((one) => samePath(one.root, root)))
  if (workspace.activeSpaceId !== space.id) await workspace.showSpace(space.id)
}
async function staged(): Promise<Stage> {
  await until(() => workspace.restored)
  for (const { name, notes } of NEIGHBOURS) {
    await enter(`/${name}`)
    for (const path of Object.keys(notes)) await workspace.open(`/${name}/${path}`)
  }
  await enter(ROOT)
  await workspace.open(at(PLAN), { activate: false })
  const pageId = workspace.openPage(location.origin + PAGE)
  await workspace.openCanvas(at(CANVAS))
  const canvas = await tabAt(at(CANVAS))
  const plan = await tabAt(at(PLAN))
  const page = workspace.tabs.find((one) => one.id === pageId) ?? null
  if (page) {
    page.note.name = PAGE_TITLE
    webPages().named(page.id, location.origin + PAGE, PAGE_TITLE)
  }
  front(canvas)
  const ours = new Set([canvas, plan, page])
  workspace.closeEach(
    workspace.tabs.filter((one) => one.path?.startsWith(`${ROOT}/`) && !ours.has(one)).map((one) => one.id),
  )
  await until(() => CanvasStore.drawing(canvas.note, workspace.tabs))
  const look = scheme()
  const here = (tab: Tab, version: number, team: readonly (typeof TEAM)[number][]) => {
    const people = team.map((one) => ({
      key: `demo-${TEAM.indexOf(one)}`,
      name: one.name,
      face: null,
      fill: one[look],
    }))
    rooms.heard(tab.note.key, version, { people, mine: 0 })
  }
  here(canvas, 3, TEAM)
  here(plan, 2, TEAM.slice(0, 2))
  if (page) here(page, 1, TEAM.slice(2))
  return { canvas, page }
}
export async function play(): Promise<void> {
  const stage = await staged()
  await (await untilLoaded(() => import('./loop'))).loop(stage, originsAt(location).site)
}

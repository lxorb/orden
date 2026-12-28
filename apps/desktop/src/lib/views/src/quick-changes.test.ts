import { readBase } from '@orden/bases'
import { HERE } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'

const disk = { text: '', refuses: false, turn: Promise.resolve() }
vi.mock('../../workspace/src/api', () => ({
  noteText: () => Promise.resolve(disk.text),
  replaceInNotes: async (_ws: unknown, [change]: { make: (now: string) => string | null }[]) => {
    await disk.turn
    const next = disk.refuses ? null : (change?.make(disk.text) ?? null)
    if (next !== null) disk.text = next
    return next === null ? 0 : 1
  },
}))
vi.mock('../../rows/src/api', () => ({
  rows: { at: () => [], settled: () => () => undefined, shown: (root?: string) => [root ?? 'every space'] },
}))
const { workspace } = await import('../../workspace/src/api')
const { LiveView } = await import('./live.svelte')
const { fenceSource, fileSource } = await import('./source')
const { addView, removeView, renameView } = await import('./edit')
const views = (...names: string[]) => `views:\n${names.map((name) => `  - type: table\n    name: ${name}\n`).join('')}`
const namesOn = (text: string) => readBase(text).views.map((one) => one.name)
const settled = () => new Promise((done) => setTimeout(done, 5))
beforeEach(() => {
  disk.refuses = false
  disk.turn = Promise.resolve()
})
async function opened(...names: string[]) {
  disk.text = views(...names)
  const live = new LiveView(fileSource('/space/All.base'))
  await live.reload()
  return live
}
test('a database lists the notes of the space it is in, and none in a file outside every space', () => {
  workspace.changeSpaces(() => ['/other', '/space'].map((root) => ({ id: root, name: root, root })))
  workspace.activeSpaceId = '/other'
  const listed = (source: ReturnType<typeof fileSource>) => {
    const live = new LiveView(source)
    live.start()()
    return live.rows
  }
  const places = ['/space/Plan.md', '/home/me/Downloads/Letter.md', HERE] as const
  expect(places.map((at) => listed(fenceSource(views('A'), at)))).toEqual([['/space'], [], ['/other']])
  expect(['/space', '/home/me/Downloads'].map((at) => listed(fileSource(`${at}/All.base`)))).toEqual([['/space'], []])
})
test('a second change to a database in a note, made while the first is written, is kept too', async () => {
  disk.text = `# Plan\n\n\`\`\`base\n${views('First')}\`\`\`\n`
  const live = new LiveView(fenceSource(views('First'), '/space/Plan.md'))
  await live.reload()
  const first = live.change((base, at) => renameView(base, at, 'Second'))
  const second = live.change((base, at) => addView(base, at))
  expect(await Promise.all([first, second])).toEqual([true, true])
  expect(disk.text).toBe(`# Plan\n\n\`\`\`base\n${views('Second', 'Second 2')}\`\`\`\n`)
})
test('a change is made to the file as it is by then, on the view it was made for', async () => {
  const live = await opened('A', 'B')
  disk.text = views('X', 'B', 'A')
  expect(await live.change((base, at) => renameView(base, at, 'Mine'))).toBe(true)
  expect(namesOn(disk.text)).toEqual(['X', 'B', 'Mine'])
  await settled()
  expect([live.view?.name, live.at]).toEqual(['Mine', 2])
  disk.text = views('X', 'B')
  expect(await live.change((base, at) => removeView(base, at))).toBe(false)
  expect(namesOn(disk.text)).toEqual(['X', 'B'])
})
test('a change shows at once, and one that was not written goes from the screen again', async () => {
  const live = await opened('A')
  disk.refuses = true
  const change = live.change((base, at) => renameView(base, at, 'Mine'))
  expect(live.view?.name).toBe('Mine')
  expect(await change).toBe(false)
  await settled()
  expect(live.view?.name).toBe('A')
})
test('a load that lands while a change is written leaves the change on screen', async () => {
  const live = await opened('A')
  let write: () => void = () => undefined
  disk.turn = new Promise((done) => (write = done))
  const loading = live.reload()
  const change = live.change((base, at) => renameView(base, at, 'Mine'))
  await loading
  expect(live.view?.name).toBe('Mine')
  write()
  await change
  await settled()
  expect([live.view?.name, disk.text]).toEqual(['Mine', views('Mine')])
})
test('the view shown and the one a menu is open for stay the same views when the file changes', async () => {
  const live = await opened('A', 'B', 'C')
  live.at = 1
  const menuFor = live.followed(2)
  disk.text = views('X', 'A', 'B', 'C')
  await live.reload()
  expect([live.view?.name, live.at, menuFor()]).toEqual(['B', 2, 3])
  await live.change((base) => removeView(base, 0))
  expect(live.view?.name).toBe('B')
  disk.text = views('A', 'B')
  await live.reload()
  expect(menuFor()).toBe(-1)
})

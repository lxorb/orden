import { SpaceRoles } from '../../../../test/roles'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'
const readOnly = new SpaceRoles()

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.mock('../../pdf/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../pdf/src/api')>()),
  pageSizes: () =>
    Promise.resolve([
      { width: 794, height: 1123 },
      { width: 816, height: 1056 },
    ]),
}))
vi.stubGlobal('localStorage', memoryStorage())
await import('../../pdf/src/api')
const { workspace } = await import('../../workspace/src/api')
await import('../../workspace-ports')
const ROOT = '/theirs'
const PAPER = `${ROOT}/paper.pdf`
const NOTE = `${ROOT}/paper.pages`
const BESIDE = JSON.stringify({
  nodes: [
    {
      id: 'p1',
      type: 'file',
      file: 'paper.pdf',
      subpath: '#page=1',
      x: -397,
      y: 0,
      width: 794,
      height: 1123,
    },
  ],
  edges: [],
  orden: { version: 1, pages: [{ id: 'p1', paper: 'a4', pattern: 'blank' }] },
})
const changes = () => disk.sent.filter((one) => /^(write_note|rename_note|delete_note|trash_item) /.test(one))
const sitting = () => ({
  frame: {
    kind: 'pane' as const,
    pane: {
      id: 'p1',
      active: 0,
      linked: false,
      tabs: [
        {
          kind: 'pdf' as const,
          path: PAPER,
          name: 'paper.pdf',
          doc: '',
          dirty: false,
          cursor: 0,
          scroll: 0,
        },
      ],
    },
  },
  focused: 'p1',
  panel: null,
})
beforeEach(async () => {
  disk.reset()
  disk.files.set(PAPER, '%PDF paper')
  readOnly.clear()
  readOnly.add(ROOT)
  workspace.changeSpaces(() => [{ id: 't', name: 'Theirs', root: ROOT }])
  workspace.activeSpaceId = 't'
  workspace.tabs = []
  workspace.activeTabId = null
  workspace.previewTabId = null
  await workspace.loadTree()
  disk.sent.length = 0
})
describe('a PDF in a space shared to be read', () => {
  test('a click on its row writes nothing and renames nothing', async () => {
    await workspace.openEntry(PAPER, { preview: true })
    expect(changes()).toEqual([])
    expect([...disk.files.keys()]).toEqual([PAPER])
  })
  test('opens as itself, its pages in memory', async () => {
    await workspace.openPdf(PAPER)
    const tab = workspace.tabs.find((one) => one.path === PAPER)
    expect(tab?.kind).toBe('pdf')
    expect(tab?.note.dirty).toBe(false)
    const held = JSON.parse(tab?.note.text ?? '{}') as { nodes?: { file?: string }[] }
    expect(held.nodes?.map((one) => one.file)).toEqual(['paper.pdf', 'paper.pdf'])
  })
  test('does not take in the notebook an older build made beside it', async () => {
    disk.files.set(NOTE, BESIDE)
    await workspace.openPdf(PAPER)
    await workspace.openPages(NOTE)
    expect(changes()).toEqual([])
    expect(disk.files.has(PAPER)).toBe(true)
  })
  test('comes back from an older sitting as itself, and nothing is written', async () => {
    await workspace.applyLayout(sitting())
    expect(changes()).toEqual([])
    expect(workspace.tabs.find((one) => one.path === PAPER)?.kind).toBe('pdf')
  })
  test('held by a notebook, opens that note, read as it is', async () => {
    const held = `${ROOT}/Lecture.pages.pdf`
    const holder = `${ROOT}/Lecture.pages`
    disk.files.set(held, '%PDF paper')
    disk.files.set(holder, BESIDE.replace('paper.pdf', 'Lecture.pages.pdf'))
    await workspace.loadTree()
    disk.sent.length = 0
    await workspace.openPdf(held, 1)
    expect(workspace.tabs.map((one) => `${one.kind} ${one.path}`)).toEqual([`pages ${holder}`])
    expect(changes()).toEqual([])
  })
  test('with an older build’s notebook beside it, opens that note, read as it is', async () => {
    disk.files.set(NOTE, BESIDE)
    await workspace.loadTree()
    disk.sent.length = 0
    await workspace.openPdf(PAPER)
    expect(workspace.tabs.map((one) => `${one.kind} ${one.path}`)).toEqual([`pages ${NOTE}`])
    expect(changes()).toEqual([])
  })
  test('comes back from an older sitting as the notebook beside it', async () => {
    disk.files.set(NOTE, BESIDE)
    await workspace.loadTree()
    disk.sent.length = 0
    await workspace.applyLayout(sitting())
    expect(workspace.tabs.map((one) => `${one.kind} ${one.path}`)).toEqual([`pages ${NOTE}`])
    expect(changes()).toEqual([])
  })
  test('is turned into its notebook where the space may be written', async () => {
    readOnly.clear()
    await workspace.openPdf(PAPER)
    expect(disk.files.has(NOTE)).toBe(true)
    expect(disk.files.has(`${ROOT}/paper.pages.pdf`)).toBe(true)
  })
})

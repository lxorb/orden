import { NEVER_OVER } from '@orden/contracts'
import { linearly } from '../../../../../../scripts/growth'
import { posix } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { callerOf } from '../../automation/src/api'

const tabs: { id: string; kind: string; path: null }[] = [{ id: 'e1', kind: 'explorer', path: null }]
const recorded: unknown[] = []
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get tabs() {
      return tabs
    },
    spaces: [{ root: '/home/me/Orden/Work' }],
    undone: { record: (one: unknown) => recorded.push(one) },
  },
}))
interface FakeView {
  listing: { path: string; own: boolean }
  folder: string
  rows: { name: string; folder: boolean; size: number; modified: number }[]
  chosen: string[]
  search: null
  picked: string[]
  went: string[]
  wrong: string | null
  appear: () => Promise<void>
  go: (folder: string) => Promise<void>
  pathOf: (name: string) => string
  pickNames: (names: string[]) => void
  reload: () => Promise<void>
  tell: (words: string) => void
}
function fakeView(): FakeView {
  const made: FakeView = {
    listing: { path: '/home/me/Downloads', own: false },
    folder: '/home/me/Downloads',
    rows: [
      { name: 'a.zip', folder: false, size: 3, modified: 0 },
      { name: 'b.pdf', folder: false, size: 4, modified: 0 },
    ],
    chosen: [],
    search: null,
    picked: [],
    went: [],
    wrong: null,
    appear: () => Promise.resolve(),
    go: (folder: string) => {
      made.went.push(folder)
      made.listing = { ...made.listing, path: folder }
      return Promise.resolve()
    },
    pathOf: (name: string) => `${made.listing.path}/${name}`,
    pickNames: (names: string[]) => {
      made.picked = names
    },
    reload: () => Promise.resolve(),
    tell: () => undefined,
  }
  return made
}
let view = fakeView()
vi.mock('./view.svelte', () => ({ viewOf: () => view }))
const trashed: string[][] = []
const carried: { paths: string[]; to: string; how: string }[] = []
const fences: boolean[] = []
let carries = true
vi.mock('./changes', () => ({
  changeable: () => true,
  trash: async (_view: unknown, paths: string[], _asked: boolean, tell: (said: string) => void) => {
    trashed.push(paths)
    await Promise.resolve()
    if (paths[0]?.endsWith('in-use.zip')) tell(`${paths[0]} is in use`)
  },
  carry: (_view: unknown, paths: string[], to: string, how: string, options: { fenced?: boolean } = {}) => {
    carried.push({ paths, to, how })
    fences.push(options.fenced === true)
    return Promise.resolve(carries ? [] : paths)
  },
  renamePath: () => Promise.resolve(),
}))
const reached: string[] = []
vi.mock('./commands', () => ({
  listFolder: (path: string) => {
    reached.push(path)
    return Promise.resolve({ path, own: path.includes('.config/orden'), entries: [] })
  },
  makeIn: (folder: string, name: string) => {
    reached.push(folder)
    return Promise.resolve(`${folder}/${name}`)
  },
}))
vi.mock('./open', () => ({
  inASpace: (path: string) => path.startsWith('/home/me/Orden/'),
  openExplorer: (folder: string) => {
    reached.push(folder)
    return Promise.resolve(tabs[0])
  },
}))
const asked: { command: string; args: Record<string, unknown> }[] = []
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  platform: () => 'linux',
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command === 'agents_paths') {
      const paths = args.paths as string[]
      if (paths.some((one) => one.includes('nas'))) return Promise.reject(new Error('is on another computer'))
      return Promise.resolve(paths.map((one) => posix.normalize(one.replace(/^~/, '/home/me'))))
    }
    asked.push({ command, args })
    return Promise.resolve({ status: 'ok', result: {} })
  },
}))
const { explorerTabs, namesAt } = await import('./agent-verbs')
const call = (args: Record<string, unknown>, mode = 'confirm') =>
  explorerTabs({
    verb: 'explorer_tabs',
    args,
    caller: callerOf({ id: 'claude', name: 'Claude', scopes: ['files'], mode }),
    over: NEVER_OVER,
  }).catch((error: unknown) => error)
beforeEach(() => {
  view = fakeView()
  asked.length = 0
  reached.length = 0
  trashed.length = 0
  carried.length = 0
  recorded.length = 0
  carries = true
})
describe("an agent's file explorer", () => {
  test('lists the tabs and what each shows, marked as the disk’s words', async () => {
    expect(await call({ op: 'list' })).toMatchObject({
      result: { tabs: [{ tab: 'e1', folder: '/home/me/Downloads' }] },
      untrusted: 'the names of files on this computer',
    })
  })
  test('goes to a folder under ~/, asking first as files outside the spaces do', async () => {
    expect(await call({ op: 'go', tab: 'e1', path: '~/Music' })).toMatchObject({ status: 'ok' })
    expect(view.went).toEqual(['/home/me/Music'])
    expect(asked[0]).toMatchObject({
      command: 'agents_ask',
      args: { category: 'files', site: '/home/me/Music' },
    })
  })
  test('never reaches Orden’s own folder', async () => {
    expect(await call({ op: 'go', tab: 'e1', path: '~/.config/orden' })).toMatchObject({
      code: 'not_granted',
    })
    expect(view.went).toEqual([])
  })
  test('picks a thousand of a thousand rows without comparing each with each', () => {
    const names = Array.from({ length: 4000 }, (_, at) => `File ${at}.txt`)
    const picked = linearly((count) => {
      const rows = names.slice(0, count).map((name) => ({ name }))
      const paths = names.slice(0, count).map((name) => `/home/me/Downloads/${name}`)
      return namesAt(rows, (name) => `/home/me/Downloads/${name}`, paths, true)
    }, 4000)
    expect(picked).toHaveLength(4000)
  })
  test('names at most 1000 paths at once, and asks about none past that', async () => {
    const many = Array.from({ length: 1001 }, (_, at) => `f${at}.txt`)
    for (const op of ['select', 'trash', 'copy']) {
      expect(await call({ op, tab: 'e1', paths: many, to: '~/Documents' }), op).toMatchObject({
        code: 'bad_arguments',
      })
    }
    expect(trashed).toEqual([])
    expect(carried).toEqual([])
  })
  test('picks and trashes through the tab, so the reader can undo it', async () => {
    await call({ op: 'select', tab: 'e1', paths: ['a.zip'] })
    expect(view.picked).toEqual(['a.zip'])
    expect(await call({ op: 'trash', tab: 'e1', paths: ['a.zip'] })).toMatchObject({ status: 'ok' })
    expect(trashed).toEqual([['/home/me/Downloads/a.zip']])
    expect(asked.at(-1)).toMatchObject({ args: { category: 'trashing' } })
  })
  test('moves and copies outside the spaces only, and sends a space’s files to the note tools', async () => {
    await call({ op: 'copy', tab: 'e1', paths: ['b.pdf'], to: '~/Documents' })
    expect(carried).toEqual([{ paths: ['/home/me/Downloads/b.pdf'], to: '/home/me/Documents', how: 'copy' }])
    const refused = await call({
      op: 'move',
      tab: 'e1',
      paths: ['b.pdf'],
      to: '/home/me/Orden/Work/Inbox',
    })
    expect(refused).toMatchObject({ code: 'not_granted' })
    expect(carried).toHaveLength(1)
  })
  test('a move or copy that did not happen, though nothing was said, is answered as failed', async () => {
    carries = false
    for (const op of ['copy', 'move']) {
      expect(await call({ op, tab: 'e1', paths: ['b.pdf'], to: '~/Documents' }, 'autonomous'), op).toMatchObject({
        code: 'failed',
      })
    }
  })
  test('two at work in one tab each hear only what befell their own files', async () => {
    const [stuck, fine] = await Promise.all(
      ['in-use.zip', 'a.zip'].map((one) => call({ op: 'trash', tab: 'e1', paths: [one] }, 'autonomous')),
    )
    expect(stuck).toMatchObject({ code: 'failed', message: '/home/me/Downloads/in-use.zip is in use' })
    expect(fine).toMatchObject({ status: 'ok' })
  })
  test('makes a folder that one undo takes away again', async () => {
    await call({ op: 'mkdir', tab: 'e1', name: 'Scans' }, 'unsupervised')
    expect(recorded).toEqual([{ kind: 'outside', op: 'made', path: '/home/me/Downloads/Scans' }])
  })
})
test('a path that steps aside with .. is never carried, so nothing leaves the spaces by way of a folder outside them', async () => {
  for (const [path, code] of [
    ['../Orden/Work/Private/Diary.md', 'bad_arguments'],
    ['/home/me/Downloads/../Orden/Work/Private/Diary.md', 'not_granted'],
  ]) {
    const answer = await call({ op: 'copy', tab: 'e1', paths: [path], to: '~/Downloads' }, 'autonomous')
    expect(answer).toMatchObject({ code })
  }
  expect(carried).toEqual([])
})
test('no verb lists, asks about or changes a path the crate did not find on this computer', async () => {
  const far = '//nas/photos'
  const calls = [
    { op: 'open', path: far },
    { op: 'go', path: far },
    { op: 'select', paths: [`${far}/a.png`] },
    { op: 'trash', paths: ['a.zip', `${far}/a.png`] },
    { op: 'rename', paths: [`${far}/a.png`], name: 'b.png' },
    { op: 'copy', paths: ['a.zip'], to: far },
    { op: 'move', paths: [`${far}/a.png`], to: '~/Documents' },
  ]
  const onANetworkTab = ['go', 'select', 'trash', 'rename', 'copy', 'move', 'mkdir'].map((op) => ({
    op,
    path: 'a.zip',
    to: '~/Documents',
    name: 'b.zip',
  }))
  const refusedAll = async (all: Record<string, unknown>[]) => {
    for (const one of all) {
      const answer = await call({ tab: 'e1', ...one }, 'autonomous')
      expect(answer, String(one.op)).toMatchObject({ code: 'bad_arguments', message: 'is on another computer' })
    }
  }
  const appeared = vi.fn(() => Promise.resolve())
  await refusedAll(calls)
  view = { ...fakeView(), appear: appeared, listing: { path: far, own: false } }
  await refusedAll(onANetworkTab)
  view = { ...fakeView(), appear: appeared, folder: far, listing: null as never }
  await refusedAll(onANetworkTab)
  expect([reached, asked, trashed, carried, view.picked, view.went]).toEqual([[], [], [], [], [], []])
  expect(appeared).not.toHaveBeenCalled()
})
test('an agent’s copy is carried fenced, so a source that is a space by another spelling is refused where it is read', async () => {
  fences.length = 0
  await call({ op: 'copy', tab: 'e1', paths: ['a.zip'], to: '~/Desktop' }, 'autonomous')
  expect(fences).toEqual([true])
})

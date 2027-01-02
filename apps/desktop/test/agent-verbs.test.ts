import { freshOf, tokenOf, withLook } from './look'
import {
  type AgentTool,
  providePort,
  type Reach,
  runAgentVerb,
  TODO_TOOLS,
  type WebLent,
  webPages,
  type AgentsMay,
  type Touches,
} from '@orden/contracts'
import { bodyFor } from '@orden/markdown/note-name'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { AGENT_WINDOW_VERBS } from '../src/lib/agent-protocol/src/api'
import TOOL_TABLE from '../src/lib/agent-protocol/src/tools.json'
import {
  answeredWithin,
  answerThreadSpaces,
  type Caller,
  callerOf,
  READER,
  stopHeard,
} from '../src/lib/automation/src/api'
import { hearAgents, tellAgents } from '../src/lib/automation/test/fakes'
import { FileOps, keeping, type Kind } from '../src/lib/file-ops/src/api'
import { freshAnswer } from './disk'
import { elapse } from './effects/settle'

vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
type Args = Record<string, unknown>
const work = { id: 'work', name: 'Work', root: '/s/Work' }
const home = { id: 'home', name: 'Home', root: '/s/Home' }
const secret = { id: 'secret', name: 'Secret', root: '/s/Secret' }
const SPACES = [work, home, secret]
const files = new Map<string, string>()
const folders = new Set<string>()
const realOf = new Map<string, string>()
const unsure = new Set<string>()
interface Entry {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Entry[]
}
function treeOf(root: string): Entry {
  const entry = (path: string, is_dir: boolean): Entry => ({
    name: path.slice(path.lastIndexOf('/') + 1),
    path,
    is_dir,
    modified: 1,
    created: 1,
    children: [],
  })
  const at = new Map([[root, entry(root, true)]])
  const under = (path: string, is_dir: boolean): Entry => {
    const known = at.get(path)
    if (known) return known
    const made = entry(path, is_dir)
    under(path.slice(0, path.lastIndexOf('/')), true).children.push(made)
    at.set(path, made)
    return made
  }
  for (const path of [...folders].sort()) if (path.startsWith(`${root}/`)) under(path, true)
  for (const path of [...files.keys()].sort()) if (path.startsWith(`${root}/`)) under(path, false)
  return under(root, true)
}
const tab = (id: string, kind: string, path: string | null, paneId: string, home: string | null = 'work') => ({
  id,
  kind,
  path,
  paneId,
  shown: path?.split('/').at(-1)?.replace(/\..*/, '') ?? id,
  page: 4,
  note: { live: { readerAt: null }, shared: null, home },
})
type Tab = ReturnType<typeof tab>
const tabs: Tab[] = []
const marks: Record<string, { kind: string; path: string; text: string }[]> = {}
const workspace = {
  spaces: SPACES,
  shownSpaces: SPACES,
  rootHolding: (path: string) => SPACES.find((one) => path.startsWith(`${one.root}/`))?.root ?? null,
  itemMeta: { of: () => null, set: () => undefined, hear: () => undefined },
  activeSpaceId: 'work',
  get activeSpace() {
    return SPACES.find((one) => one.id === this.activeSpaceId) ?? null
  },
  get wholeTree() {
    return treeOf(this.activeSpace?.root ?? '')
  },
  tabs,
  panes: { focusedId: 'p1', at: (id: string) => (id === 'p3' ? null : { id }) },
  spaceOf: (note: { home: string | null }) => note.home,
  activeTabId: 't1',
  previewTabId: null,
  outside: (path: string) => !SPACES.some((one) => path.startsWith(`${one.root}/`)),
  get active() {
    return tabs[0]
  },
  showSpace: vi.fn(),
  keepsArchived: (path: string) => path === '/s/Home/Old.md',
  remove: vi.fn((path: string) => Promise.resolve(void files.delete(path))),
  rename: vi.fn(() => Promise.resolve()),
  moveMany: vi.fn(() => Promise.resolve()),
  loadTree: vi.fn(() => Promise.resolve()),
  openEntry: vi.fn((_path: string, _how?: object) => Promise.resolve()),
  openPage: vi.fn(() => 't1'),
  close: vi.fn(),
  activate: vi.fn(),
  split: vi.fn(),
  moveTab: vi.fn(),
  showing: (pane: string) => tabs.find((one) => one.paneId === pane) ?? null,
  webAddressOf: () => 'https://docs.example/',
  archive: { keysOf: (root: string) => new Set(root === '/s/Home' ? ['Old.md'] : []) },
  leftOutOf: (root: string) => (root === '/s/Home' ? ['Old.md'] : []),
  bookmarks: {
    of: (root: string) => marks[root] ?? [],
    put: (root: string, list: (typeof marks)[string]) => (marks[root] = list),
    remove: vi.fn(),
  },
  documentAt: () => null,
  fileOps: new FileOps(),
  holdingUnder: vi.fn((_path: string, run: () => Promise<void>) => run()),
  undone: { moved: () => undefined },
  renameOnDisk: async (from: string, to: string) => {
    const { invoke } = await import('../src/lib/platform/src/tauri')
    await invoke('rename_note', { from, to })
  },
  fileCame: vi.fn(() => Promise.resolve()),
  fileMoved: vi.fn((from: string, to: string, kind: Kind) =>
    workspace.fileOps.tell({ op: 'moved', from, to, kind, root: '/s/Home' }),
  ),
}
const pictures = vi.hoisted(() => ({
  bytes: new Map<string, Uint8Array>(),
  work: new Map<string, Uint8Array>(),
  kept: [] as { name: string; type: string; note: string | null; address: string }[],
  uploaded: true,
  signedIn: true,
}))
vi.mock('../src/lib/workspace/src/api', async () => {
  const { holdPicture, sha256 } = await import('../src/lib/platform/src/api')
  const keepPicture = async (file: File, note: string | null) => {
    const bytes = await file.arrayBuffer()
    const hash = await sha256(bytes)
    holdPicture(hash, new Blob([bytes], { type: file.type }))
    const address = `https://orden.so/i/${hash}.${file.name.split('.').pop() ?? 'png'}`
    pictures.kept.push({ name: file.name, type: file.type, note, address })
    return { address, uploaded: pictures.uploaded }
  }
  const picturesFound = () => import('../src/lib/workspace/src/pictures-found')
  return {
    workspace,
    agentMarks: { opened: {}, on: {} },
    picturesFound,
    uploadsPictures: () => pictures.signedIn,
    keepPicture,
    storeBeside: async (bytes: ArrayBuffer, note: string, name: string) => {
      const file = (await picturesFound()).pictureFile(new Uint8Array(bytes), name)
      if (file instanceof File) return (await keepPicture(file, note)).address
      const { saveAsset } = await import('../src/lib/file-writes/src/api')
      return saveAsset(note, 'files', name, new Uint8Array(bytes))
    },
  }
})
const asked: { command: string; args: Args }[] = []
const NEEDS = { status: 'needs_approval', approval: 'a1', summary: 's' }
const OK = { status: 'ok', result: {} }
let answer: Args = OK
let beforeAnswer = (): void => undefined
const PAGE = { url: 'https://docs.example/a', title: 'A page', html: '<article><p>Words of the page.</p></article>' }
let captured: Args = {}
let fetched: Args = {}
let log: unknown[] = []
const shell = { hangs: false, output: null as { onmessage: (message: unknown) => void } | null }
const there = (path: string) => files.has(path) || folders.has(path) || pictures.bytes.has(path)
const overOther = (held: string | undefined, was: unknown) =>
  was !== undefined && was !== 'none' && (was as { token?: string }).token !== tokenOf(held ?? '')
const PAD = '/app/Scratchpad.md'
async function crate(command: string, args: Args = {}): Promise<unknown> {
  asked.push({ command, args })
  const path = typeof args.path === 'string' ? args.path : ''
  const real = realOf.get(path) ?? path
  switch (command) {
    case 'held_at': {
      if (!there(real)) return null
      const rootOf = (one: string) => /^\/s\/[^/.]+(?=\/)/.exec(one)?.[0] ?? null
      return { root: rootOf(real), written: rootOf(path), path: real }
    }
    case 'read_tree':
      return treeOf(String(args.root))
    case 'read_note':
      if (!files.has(real)) throw new Error('gone')
      return files.get(real)
    case 'file_there':
      if (unsure.has(path)) throw new Error('the disk did not answer')
      return realOf.has(path) || there(path)
    case 'path_exists':
      return there(real)
    case 'write_note':
      if (freshOf(args) === undefined ? overOther(files.get(real), args.was) : realOf.has(path)) return 'changed'
      realOf.delete(path)
      files.set(path, String(args.content))
      return freshAnswer(args)
    case 'rename_note':
      files.set(String(args.to), files.get(String(args.from)) ?? '')
      files.delete(String(args.from))
      return undefined
    case 'create_folder':
      folders.add(path)
      return undefined
    case 'own_place':
      return PAD
    case 'spaces_root':
      return '/s'
    case 'agents_ask':
      beforeAnswer()
      return answer
    case 'agents_dialog_path':
      return answer
    case 'agents_capture':
      return captured
    case 'agents_picture':
      return fetched
    case 'agents_log':
      return log
    case 'save_asset':
      return `files/${String(args.name)}`
    case 'read_asset': {
      const bytes = pictures.bytes.get(path)
      if (!bytes) throw new Error('not there')
      return `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`
    }
    case 'agent_work_picture': {
      const bytes = pictures.work.get(String(args.target))
      if (!bytes) throw new Error('not there')
      return bytes.slice().buffer
    }
    case 'pty_spawn':
      shell.output = args.output as typeof shell.output
      return undefined
    case 'pty_write':
      if (args.data === 'exit\r' && !shell.hangs) shell.output?.onmessage({ exit: 0 })
      return undefined
    default:
      return null
  }
}
vi.mock('../src/lib/platform/src/tauri', () => ({
  invoke: withLook(crate),
}))
vi.mock('../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: (message: unknown) => void = () => undefined
  },
}))
const othersWrite = new Set<string>()
const readOnly = new Set<string>()
vi.mock('../src/lib/sharing/src/api', () => {
  const reachedAs = (path: string | null) =>
    path?.startsWith('/s/Home/') ? 'space' : path !== null && othersWrite.has(path) ? 'note' : null
  return {
    trustsHtmlAt: () => true,
    isShared: (root: string) => root === '/s/Home',
    reachedByOthers: (path: string | null) => reachedAs(path) !== null,
    reachedAs,
    reachedByOthersIn: (root: string) =>
      root === '/s/Home' || [...othersWrite].some((path) => path.startsWith(`${root}/`)),
    canWriteAt: (path: string) => ![...readOnly].some((root) => path.startsWith(`${root}/`)),
    canWriteWordsAt: (path: string) => ![...readOnly].some((root) => path.startsWith(`${root}/`)),
    roleOf: (root: string) => (readOnly.has(root) ? 'read' : 'owner'),
  }
})
const indexed: { root: string; asked: string; args: unknown[] }[] = []
vi.mock('../src/lib/link-index/src/api', () => {
  class Links {
    root = '/s/Work'
    archivedIn: (root: string) => ReadonlySet<string> = () => new Set()
    build = async (root: string) => (this.root = root)
    hearShown = () => undefined
    hearOwn = () => undefined
    hearMoves = () => undefined
    readOf = async (root: string) => Object.assign(new Links(), { root })
    backlinks(path: string) {
      const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '')
      return [...files]
        .filter(([at, text]) => at.startsWith(`${this.root}/`) && text.includes(`[[${name}]]`))
        .map(([at]) => ({ path: at.slice(this.root.length + 1), name: '', line: 2, text: ` [[${name}]] ` }))
    }
    outgoing = () => []
    fileFor = () => null
    retarget = async (...args: unknown[]) => indexed.push({ root: this.root, asked: 'retarget', args })
    noteSaved = () => undefined
  }
  return { links: new Links(), spaceLinks: () => new Links() }
})
vi.mock('@orden/scan/search/query', () => ({
  parseQuery: (text: string) => ({ text }),
}))
const searched: string[] = []
let ended = 'whole'
vi.mock('../src/lib/search/src/api', () => ({
  searched: async (root: string, query: { text: string }, _most: number, excluded: string[]) => {
    searched.push(root)
    const hits = [...files]
      .filter(([at]) => at.startsWith(`${root}/`) && !excluded.some((one) => at.endsWith(one)))
      .filter(([, text]) => text.toLowerCase().includes(query.text.toLowerCase()))
      .map(([at, text]) => ({ path: at, name: '', line: 0, text: text.split('\n')[0] ?? '', ranges: [] }))
    return ended === 'whole' ? { ended, hits } : { ended, some: hits }
  },
}))
interface At {
  path: string
  space: string
}
const TASKS = [{ anchor: { task: 'Buy milk' }, done: false, line: 2 }]
const fileAt = (at: At) => `${SPACES.find((one) => one.id === at.space)?.root ?? ''}/${at.path}`
const docs = {
  readNote: vi.fn(async (at: At) => {
    const text = files.get(fileAt(at)) ?? ''
    return { ...at, rev: 'r1', open: false, typing: false, text, tasks: TASKS }
  }),
  changeNote: vi.fn(async (_agent: unknown, at: At, make: (text: string) => string) => {
    const was = files.get(fileAt(at)) ?? ''
    const text = make(was)
    files.set(fileAt(at), text)
    return { path: at.path, edits: text === was ? 0 : 1, lines: [] }
  }),
  editNote: vi.fn(
    async (_agent: unknown, at: At, _edits?: unknown, _rev?: string, _due?: AbortSignal): Promise<unknown> => ({
      path: at.path,
    }),
  ),
  writeNote: vi.fn(async (_agent: unknown, at: At, _text?: string, _rev?: string) => ({ path: at.path, edits: 1 })),
}
vi.mock('../src/lib/agent-docs/src/late', () => ({ notes: docs }))
vi.mock('../src/lib/automation/src/agent-events', async () => ({
  hearAgents: (await import('../src/lib/automation/test/fakes')).hearAgents,
}))
void hearAgents(stopHeard)
const shownDialogs = vi.hoisted(() => [] as string[])
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: () => Promise.resolve(shownDialogs.push('save') ? '/reader/Plan.md' : null),
}))
const ran: string[] = []
const pictured: (Reach | undefined)[] = []
let pngOver = (): void => undefined
vi.mock('../src/lib/commands/src/api', () => {
  const row = (id: string, [touches, agents]: Reaches, more: object = {}) => ({
    ...{ id, touches, agents, label: id, run: () => ran.push(id) },
    ...more,
  })
  type Reaches = readonly [Touches, AgentsMay]
  const READER: Reaches = ['nothing', 'reader']
  const EXPORT: Reaches = ['note-and-space', 'notes.read']
  const PLAIN: [string, Reaches][] = [
    ['files space:home close-all settings graph', ['nothing', 'view']],
    ['new-unique new-canvas new-database', ['nothing', 'new-note']],
    ['close-window row-from-next-year import protect.lock', READER],
    ['copy-uri', ['note', 'reader']],
    ['share', ['nothing', 'sharing']],
    ['theme:night', ['nothing', 'settings']],
    ['reformat edit.delete-line', ['note', 'notes.write']],
    ['undo-file', ['everywhere', 'tree']],
  ]
  return {
    appCommands: () => [
      ...PLAIN.flatMap(([ids, reaches]) => ids.split(' ').map((id) => row(id, reaches))),
      row('record', ['note', 'reader'], { byHand: true }),
      row('new-terminal', READER, { ownWindow: true }),
      row('export-docx', EXPORT, { disabled: true }),
      row('export-pdf', EXPORT, {
        run: async (path?: (write: boolean) => Promise<string | null>, reach?: Reach) => {
          pictured.push(reach)
          ran.push(`export-pdf:${(await path?.(true)) ?? 'cancelled'}`)
        },
      }),
      row('export-html', EXPORT, {
        run: () =>
          import('../src/lib/ui-kit/src/api').then(({ busy }) =>
            busy.doing('Exporting', () => Promise.reject(new Error('the page would not render')), 'export-html'),
          ),
      }),
      row('export-png', EXPORT, {
        run: () => {
          ran.push('export-png')
          return new Promise<void>((resolve) => (pngOver = resolve))
        },
      }),
    ],
  }
})
providePort('export.notePicture', {
  png: (_note, _width, _look, reach) => {
    pictured.push(reach)
    return Promise.resolve(null)
  },
})
const rows = { numbers: false, accent: 'violet', languages: new Set(['en']) }
vi.mock('../src/lib/settings/src/declarations', () => ({
  declarations: () =>
    Promise.resolve([
      {
        kind: 'switch',
        key: 'editor.numberHeadings',
        label: 'Number headings',
        hint: '',
        get: () => rows.numbers,
        set: (on: boolean) => (rows.numbers = on),
      },
      {
        kind: 'swatches',
        key: 'appearance.accent',
        label: 'Accent',
        hint: '',
        options: [{ value: 'violet' }, { value: 'blue' }],
        get: () => rows.accent,
        set: (value: string) => (rows.accent = value),
      },
      {
        kind: 'segmented',
        key: 'appearance.mode',
        label: 'Mode',
        hint: '',
        options: [{ value: 'light' }, { value: 'dark' }],
        get: () => 'light',
        set: () => undefined,
      },
      ...['en', 'de'].map((member) => ({
        kind: 'switch',
        key: 'spelling.languages',
        member,
        label: member,
        hint: '',
        get: () => rows.languages.has(member),
        set: (on: boolean) => (on ? rows.languages.add(member) : rows.languages.delete(member)),
      })),
    ]),
}))
const lend = vi.fn((_tab: string, _as: WebLent) => Promise.resolve())
providePort('web.lending', {
  lend,
  unlend: () => undefined,
  readerStore: () => Promise.resolve(null),
})
const { webNotes } = await import('../src/lib/web-tab/src/api')
providePort('web.pages', {
  ...webPages(),
  addressOf: () => PAGE.url,
  clip: () => Promise.resolve(PAGE),
  articleOf: async (page) => (await (await webNotes()).articleOf(page)).html,
  clipNote: async (page, on) => (await webNotes()).clipNote(page, on),
})
vi.mock('../src/lib/history/src/api', () => ({
  versionsOf: () => Promise.resolve([{ at: 1_000, size: 9, path: '/h/1', by: '' }]),
  versionText: () => Promise.resolve('old words'),
}))
const told = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('../src/lib/accounts/src/api', () => ({ api: { tellNoteActivity: told } }))
const synced = vi.hoisted(() => new Map<string, { id: string }>())
vi.mock('../src/lib/sync-store/src/api', () => ({
  sync: { nudge: () => undefined, pass: () => Promise.resolve(), tracked: (path: string) => synced.get(path) },
}))
const papersRead = vi.hoisted(() => [] as string[])
vi.mock('../src/lib/pdf/src/api', async (original) => {
  const real = await original<typeof import('../src/lib/pdf/src/api')>()
  return {
    ...real,
    openDocument: (path: string) => Promise.reject(new Error(`no PDF at ${path}`)),
    paperBytesOf: async (...[at, reach]: Parameters<typeof real.paperBytesOf>) => {
      if (await real.paperInReach(at, reach)) papersRead.push(at.file)
      return null
    },
  }
})
vi.mock('../src/lib/terminal/src/shells.svelte', () => ({
  shells: { ask: () => Promise.resolve([]), chosen: { id: 'pwsh', name: 'PowerShell' } },
}))
vi.mock('../src/lib/tasks-model/src/api', async (original) => {
  const real = await original<typeof import('../src/lib/tasks-model/src/api')>()
  const { MemoryTodoDisk } = await import('../src/lib/tasks-model/test/fakes')
  const disk = new MemoryTodoDisk()
  const store = new real.TodoStore({
    started: () => Promise.resolve(),
    openDisk: () => Promise.resolve(disk),
    now: () => Date.now(),
  })
  await store.opened({ owner: null, server: null })
  return { ...real, todos: store }
})
vi.mock('../src/lib/rows/src/rows.svelte', async () => {
  const { noteRowOf } = await import('@orden/scan/rows')
  const of = (root: string) => {
    const name = SPACES.find((one) => one.root === root)?.name ?? ''
    return [...files]
      .filter(([at]) => at.startsWith(`${root}/`) && at.endsWith('.md'))
      .map(([at, text]) => noteRowOf({ root, name }, at.slice(root.length + 1), text))
  }
  return { rows: { shown: of, ready: true, readSoon: () => Promise.resolve(true), of } }
})
await import('./agent-verbs-wired')
const { answerTheCrate } = await import('../src/lib/agent-host/src/api')
const { EXPERIMENTAL_WORD, BASES_WORD, hiddenKinds } = await import('../src/lib/gates/src/api')
const { theme } = await import('../src/lib/theme/src/api')
vi.spyOn(theme, 'setScheme').mockReturnValue(undefined)
const { protection } = await import('../src/lib/protect/src/protection.svelte')
const { unlocks } = await import('../src/lib/protect/src/unlocked.svelte')
const { BY_HAND, todos } = await import('../src/lib/tasks-model/src/api')
const { wholeText } = await import('../src/lib/agent-docs/src/api')
const EVERY =
  'context notes.read notes.write tree workspace workspace.focus browser browser.reader settings terminal'.split(' ')
const GRANT = { id: 'claude-code', name: 'Claude Code', scopes: EVERY, spaces: ['Work', 'Home'] as unknown }
const agent = (change: Args = {}): Caller =>
  callerOf({ ...GRANT, mode: 'unsupervised', programs: ['git'], ...change }, undefined, { run: 1, of: 'this call' })
const lacking = (scope: string) => agent({ scopes: EVERY.filter((one) => one !== scope), spaces: 'all' })
const onlyWork = (change: Args = {}) => agent({ spaces: ['Work'], ...change })
const inThread = (change: Args = {}) =>
  callerOf({ ...GRANT, spaces: 'all', mode: 'unsupervised', built_in: true, ...change }, 'thread-1', {
    run: 1,
    of: 'this call',
  })
const call = (verb: string, args: Args, caller: Caller = agent()) =>
  answeredWithin(caller, null, (over) => runAgentVerb(verb, args, caller, over))
const resultOf = async <T = Args>(verb: string, args: Args, caller?: Caller) =>
  ((await call(verb, args, caller)) as { result: T }).result
async function code(verb: string, args: Args, caller?: Caller): Promise<string> {
  const said = (await call(verb, args, caller)) as { status: string; code?: string }
  return said.code ?? said.status
}
const asks = () => asked.filter((one) => one.command === 'agents_ask').map((one) => one.args)
const locks: string[] = []
function lock(...paths: string[]) {
  for (const path of paths) protection.set(path.split('/').slice(0, 3).join('/'), path, 'password')
  locks.push(...paths)
}
function letAgents(path: string) {
  const covering = protection.covering(path)
  unlocks.unlock(covering)
  unlocks.letAgents(covering, true)
}
const LOGGED = { at: Date.parse('2026-09-30T09:00:01Z'), agent: 'claude-code', verb: 'read_note', status: 'ok' }
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const BOOKS = 'filters: file.inFolder("Books")\nviews:\n  - type: table\n    name: All\n'
const BLANK = '{"nodes":[],"edges":[]}'
const reads = (result: Args = {}) => (captured = { status: 'ok', result: { ...PAGE, ...result }, untrusted: PAGE.url })
function reset() {
  for (const root of ['/s/Work', '/s/Home']) {
    files.set(`${root}/Soup.md`, '# Soup\n\n- [ ] Buy milk\n')
    files.set(`${root}/board.canvas`, BLANK)
    files.set(`${root}/Books.base`, BOOKS)
    files.set(`${root}/Paper.pdf`, '%PDF')
  }
  files.set('/s/Work/Plan.md', '# Plan\n')
  files.set('/s/Work/Docs.url', '[InternetShortcut]\nURL=https://docs.example/a\n')
  files.set('/s/Home/Recipes.md', '# Recipes\n\nSee [[Soup]] tonight.\n')
  files.set('/s/Home/Old.md', '# Old soup\n')
  files.set('/s/Secret/Diary.md', '# Diary\n')
  tabs.push(
    tab('t1', 'note', '/s/Work/Plan.md', 'p1'),
    tab('t2', 'note', '/s/Work/Soup.md', 'p1'),
    tab('w1', 'web', '/s/Work/Docs.url', 'p2'),
  )
  log = [{ ...LOGGED, args: { path: 'Soup.md' } }]
  reads()
  fetched = { status: 'ok', result: { body: base64(PNG), base64: true } }
}
function emptied() {
  for (const path of locks.splice(0)) protection.set(path.split('/').slice(0, 3).join('/'), path, null)
  unlocks.lockAll()
  for (const one of [files, folders, realOf, unsure, othersWrite, readOnly, pictures.bytes, pictures.work]) one.clear()
  for (const one of [tabs, asked, indexed, searched, ran, pictured, papersRead, pictures.kept]) one.length = 0
  for (const key of Object.keys(marks)) Reflect.deleteProperty(marks, key)
  Object.assign(rows, { numbers: false, accent: 'violet', languages: new Set(['en']) })
  Object.assign(pictures, { uploaded: true, signedIn: true })
  shell.hangs = false
  answer = OK
  beforeAnswer = () => undefined
  workspace.activeSpaceId = 'work'
  answerThreadSpaces(() => null)
  hiddenKinds.change(() => [EXPERIMENTAL_WORD, BASES_WORD])
  vi.clearAllMocks()
  for (const one of Object.values(docs)) one.mockReset()
}
function afresh() {
  emptied()
  reset()
}
beforeEach(afresh)
const TOOLS = new Map<string, AgentTool['inputSchema']>(
  Object.entries({ ...TOOL_TABLE, ...TODO_TOOLS }).map(([name, one]) => [name, one.inputSchema]),
)
const takes = (verb: string, name: string) => name in (TOOLS.get(verb)?.properties ?? {})
const READS: Record<string, Args> = {
  list_notes: {},
  search_notes: { query: 'soup' },
  list_backlinks: { path: 'Soup' },
  read_note: { path: 'Soup' },
  list_versions: { path: 'Soup' },
  read_canvas: { path: 'board.canvas' },
  note_screenshot: { path: 'Soup' },
  read_pdf: { path: 'Paper.pdf' },
  pdf_highlights: { path: 'Paper.pdf', op: 'list' },
  query_base: { path: 'Books.base' },
}
const WRITES: Record<string, Args> = {
  edit_note: { path: 'Soup', edits: [{ at: { end: true }, insert_after: 'x' }] },
  write_note: { path: 'Soup', content: '# Soup!\n' },
  append_note: { path: 'Soup', content: 'More.' },
  add_picture: { path: 'Soup', data: base64(PNG) },
  set_property: { path: 'Soup', key: 'status', value: 'yes' },
  set_task: { path: 'Soup', at: { task: 'Buy milk' }, done: true },
  create_note: { path: 'Stew', content: '# Stew\n' },
  edit_rows: { paths: ['Soup'], properties: { status: 'yes' } },
  restore_version: { path: 'Soup', version: 'device:1000' },
  attach_agent_log: { note: 'Soup', session: '2026-09-30' },
  capture_to_note: { note: 'Soup', tab: 'a1', as: 'clip' },
  edit_canvas: { path: 'board.canvas', ops: [{ op: 'add_card', text: 'Hi' }] },
  edit_base: { path: 'Books.base', ops: [{ op: 'add_view', type: 'cards', name: 'Wall' }] },
  add_row: { base: 'Books.base', title: 'Emma' },
  bookmarks: { op: 'add', path: 'Soup.md' },
  move_file: { path: 'Soup.md', to: 'Food/Soup.md' },
  trash_file: { path: 'Soup', if_rev: wholeText('# Soup\n\n- [ ] Buy milk\n').rev },
  create_folder: { path: 'Drinks' },
}
const ACTS = { ...READS, ...WRITES }
const NO_PLACE_OF_A_FILE = ['get_context', 'list_chats', 'workspace_tabs', 'note_editor', 'time_files', 'run_terminal']
const without = (from: Record<string, Args>, ...verbs: string[]) =>
  Object.entries(from).filter(([verb]) => !verbs.includes(verb))
const inHome = (args: Args): Args => ({ ...args, space: 'Home' })
const PLACES = ['path', 'note', 'base']
const filed = (args: Args) => PLACES.map((key) => args[key]).find((one) => typeof one === 'string') ?? 'Soup'
const fileOf = (args: Args) => (filed(args).includes('.') ? filed(args) : `${filed(args)}.md`)
const at = (args: Args, path: string): Args =>
  Object.fromEntries(
    Object.entries(args).map(([key, value]) => {
      if (key === 'paths') return [key, [path]]
      return [key, PLACES.includes(key) ? path : value]
    }),
  )
const MADE = /"[0-9a-f]{16}"/g
const CHANGES = ['write_note', 'rename_note', 'create_folder', 'save_asset', 'snapshot_note', 'pty_spawn']
const held = () => ({
  files: Object.fromEntries(files),
  folders: [...folders],
  marks: JSON.stringify(marks),
  told: asked.filter((one) => CHANGES.includes(one.command)),
  kept: pictures.kept.length,
  docs: [docs.editNote, docs.writeNote, docs.changeNote].map((one) => one.mock.calls.length),
  removed: workspace.remove.mock.calls.length,
})
async function eachRefused(acts: [string, Args][], wanted: string, caller: () => Caller, before: () => void) {
  for (const [verb, args] of acts) {
    afresh()
    before()
    const was = held()
    expect([verb, await code(verb, args, caller())]).toEqual([verb, wanted])
    expect(held(), verb).toEqual(was)
  }
}

describe('every verb', () => {
  test('that takes a space is in the table the laws below run over', () => {
    const placed = Object.keys(AGENT_WINDOW_VERBS).filter((verb) => takes(verb, 'space'))
    expect(placed.sort()).toEqual([...Object.keys(ACTS), ...NO_PLACE_OF_A_FILE].sort())
  })
  test('is held to its tool’s schema before it runs, and the reader’s typed command line is not', async () => {
    for (const verb of Object.keys(AGENT_WINDOW_VERBS)) {
      expect(await call(verb, { nonsense: 1 })).toMatchObject({ message: `${verb} takes no nonsense.` })
      for (const [key, { type }] of Object.entries(TOOLS.get(verb)?.properties ?? {})) {
        if (typeof type !== 'string') continue
        expect(await call(verb, { [key]: type === 'string' ? ['x'] : 'x' })).toMatchObject({
          code: 'bad_arguments',
          message: expect.stringContaining(`${verb} takes ${key} as `) as string,
        })
      }
    }
    expect(asked).toEqual([])
    expect(await code('list_notes', { folder: null, kind: null })).toBe('ok')
    expect(await code('list_notes', { limit: '2' }, READER)).toBe('ok')
  }, 60_000)
  test('finds no space it was not granted, and does nothing there', async () => {
    const acts = Object.entries(ACTS).map(([verb, args]): [string, Args] => [verb, inHome(args)])
    await eachRefused(acts, 'no_such_space', onlyWork, () => undefined)
    expect(await call('read_note', { path: 'Diary', space: 'Secret' })).toMatchObject({
      message: 'there is no space called Secret',
    })
    expect(await resultOf('list_spaces', {})).toMatchObject([{ name: 'Work', open: true }, { name: 'Home' }])
    await call('search_notes', { query: 'diary' })
    expect(searched).toEqual(['/s/Work', '/s/Home'])
    expect(await resultOf('list_notes', { space: 'Secret' }, READER)).toMatchObject([{ path: 'Diary.md' }])
  })
  test('takes a path neither out of the space nor, to write, into a hidden folder', async () => {
    const named = without(ACTS, 'list_notes', 'search_notes')
    for (const path of ['../Secret/Diary', '/s/Secret/Diary', '.obsidian/app']) {
      const acts = path.startsWith('.obsidian')
        ? named.filter(([verb]) => verb in WRITES && verb !== 'bookmarks')
        : named
      const moved = acts.map(([verb, args]): [string, Args] => [
        verb,
        at(args, `${path}${/\.\w+$/.exec(fileOf(args))?.[0] ?? ''}`),
      ])
      await eachRefused(moved, 'bad_arguments', agent, () => undefined)
    }
    await eachRefused([['move_file', { path: 'Soup.md', to: '../Secret/x' }]], 'bad_arguments', agent, () => undefined)
  })
  test('that reads or changes a file refuses one the reader protected', async () => {
    const locked = without(ACTS, 'list_notes', 'search_notes', 'list_backlinks', 'bookmarks', 'create_folder')
    for (const [verb, args] of locked) {
      await eachRefused([[verb, inHome(args)]], 'protected', agent, () => lock(`/s/Home/${fileOf(args)}`))
    }
    lock('/s/Home/Soup.md')
    unlocks.unlock(protection.covering('/s/Home/Soup.md'))
    expect(await code('read_note', { path: 'Soup', space: 'Home' })).toBe('protected')
    letAgents('/s/Home/Soup.md')
    expect(await code('read_note', { path: 'Soup', space: 'Home' })).toBe('ok')
  })
  test('that reads or changes a file does so through no link out of reach, whatever scopes it holds, nor where the engine cannot tell', async () => {
    const linked = without(
      ACTS,
      'list_notes',
      'search_notes',
      'list_backlinks',
      'bookmarks',
      'create_folder',
      'move_file',
    )
    const caller = () => onlyWork({ scopes: [...EVERY, 'files'] })
    for (const [verb, args] of linked) {
      const file = `x${/\.\w+$/.exec(fileOf(args))?.[0] ?? ''}`
      const act: [string, Args][] = [[verb, at(args, file)]]
      await eachRefused(act, 'not_found', caller, () => {
        const real = `/s/Home/${fileOf(args)}`
        files.set(real, files.get(real) ?? 'private').set(`/s/Work/${file}`, files.get(real) ?? '')
        realOf.set(`/s/Work/${file}`, real)
      })
      if (['capture_to_note', 'attach_agent_log', 'trash_file'].includes(verb)) continue
      await eachRefused(act, 'not_found', caller, () => realOf.set(`/s/Work/${file}`, '/s/Home/none'))
      await eachRefused(act, 'not_found', caller, () => unsure.add(`/s/Work/${file}`))
    }
  })
  test('that writes changes nothing in a space shared to be read', async () => {
    const acts = without(WRITES, 'bookmarks').map(([verb, args]): [string, Args] => [verb, inHome(args)])
    await eachRefused(acts, 'read_only', agent, () => readOnly.add('/s/Home'))
  })
  test('that writes asks first where every change is confirmed, by names without the endings Orden keeps to itself; a read never asks, nor anything on its own', async () => {
    const ASKED: Record<string, string> = { trash_file: 'trashing', restore_version: 'deleting' }
    const elsewhere: [string, Args, string][] = [
      ['write_setting', { key: 'scheme', value: 'dark' }, 'settings'],
      ['run_command', { id: 'share' }, 'publishing'],
      ['run_terminal', { command: 'rm -rf build' }, 'terminal'],
    ]
    const writes = Object.entries(WRITES).map(([verb, args]) => [verb, inHome(args), ASKED[verb] ?? 'writing'] as const)
    for (const [verb, args, category] of [...writes, ...elsewhere]) {
      afresh()
      answer = NEEDS
      const was = held()
      expect([verb, await code(verb, args, agent({ mode: 'confirm' }))]).toEqual([verb, 'needs_approval'])
      expect(held(), verb).toEqual(was)
      expect(asks(), verb).toMatchObject([{ call: { of: 'this call' }, category }])
      expect(String(asks()[0]?.summary), verb).not.toMatch(/\.(md|canvas)\b/)
      afresh()
      answer = NEEDS
      expect(await code(verb, args, agent({ mode: 'autonomous' })), verb).not.toBe('needs_approval')
      expect(asks(), verb).toEqual([])
    }
    for (const [verb, args] of Object.entries(READS)) await call(verb, inHome(args), agent({ mode: 'confirm' }))
    expect(asks()).toEqual([])
    answer = NEEDS
    for (const [verb, args, category] of elsewhere) {
      asked.length = 0
      expect(await code(verb, args), verb).toBe('needs_approval')
      expect(asks(), verb).toMatchObject([{ category }])
    }
  })
  test('is asked anew once what it leaves to the screen is another tab, note or space', async () => {
    answer = NEEDS
    const keys = async () => {
      asked.length = 0
      await call('create_note', { path: 'Stew' }, agent({ mode: 'confirm' }))
      await call('set_property', { tab: 't1', key: 'status', value: 'yes' }, agent({ mode: 'confirm' }))
      await call('run_command', { id: 'share' }, agent())
      return asks().map((one) => one.key)
    }
    const was = await keys()
    expect(was).toHaveLength(3)
    expect(await keys()).toEqual(was)
    if (tabs[0]) tabs[0].path = '/s/Work/Soup.md'
    const moved = await keys()
    expect(moved.map((key, at) => key === was[at])).toEqual([true, false, false])
    workspace.activeSpaceId = 'home'
    if (tabs[0]) tabs[0].path = '/s/Home/Soup.md'
    expect((await keys()).map((key, at) => key === moved[at])).toEqual([false, false, false])
  })
  test('works in the space of its thread as if it named it, never in the one in front, and moves nothing the reader sees', async () => {
    const acts = without(ACTS, 'search_notes')
    for (const [verb, args] of acts) {
      afresh()
      const named = await call(verb, inHome(args), inThread())
      afresh()
      answerThreadSpaces(() => 'home')
      const front = () => Object.entries(held().files).filter(([path]) => path.startsWith('/s/Work'))
      const [was, shown] = [front(), JSON.stringify(tabs)]
      const said = (await call(verb, args, inThread())) as { status: string }
      expect(JSON.stringify(said).replace(MADE, ''), verb).toBe(JSON.stringify(named).replace(MADE, ''))
      expect(said.status, verb).toBe(['note_screenshot', 'read_pdf'].includes(verb) ? 'error' : 'ok')
      expect(front(), verb).toEqual(was)
      expect([JSON.stringify(tabs), workspace.activeSpaceId], verb).toEqual([shown, 'work'])
      for (const one of ['showSpace', 'openEntry', 'close', 'activate', 'split'] as const) {
        expect(workspace[one], `${verb} ${one}`).not.toHaveBeenCalled()
      }
    }
    for (const [space, caller] of [
      ['left-long-ago', inThread()],
      ['secret', inThread({ spaces: ['Work'] })],
    ] as const) {
      await eachRefused(
        acts,
        'no_such_space',
        () => caller,
        () => answerThreadSpaces(() => space),
      )
    }
  })
  test('given a tab works on the tab’s own file, whatever the thread’s space, and refuses another space named with it', async () => {
    const TABS: Record<string, [string, string]> = { md: ['t2', 'note'], canvas: ['c1', 'canvas'], pdf: ['p1', 'pdf'] }
    const tabbed = Object.entries(ACTS).filter(([verb]) => takes(verb, 'tab') && takes(verb, 'path'))
    expect(tabbed.length).toBeGreaterThan(8)
    for (const [verb, { path, ...args }] of tabbed) {
      const file = fileOf({ path })
      const [id, kind] = TABS[file.split('.')[1] ?? ''] ?? ['', '']
      const open = () => {
        if (id !== 't2') tabs.push(tab(id, kind, `/s/Work/${file}`, 'p2'))
        answerThreadSpaces(() => 'home')
      }
      afresh()
      const named = await call(verb, { ...args, path, space: 'Work' }, inThread())
      afresh()
      open()
      const said = JSON.stringify(await call(verb, { ...args, tab: id }, inThread()))
      expect(said.replace(MADE, '')).toBe(JSON.stringify(named).replace(MADE, ''))
      await eachRefused([[verb, { ...args, tab: id, space: 'Home' }]], 'bad_arguments', inThread, open)
    }
  })
})
describe('the tree', () => {
  test('lists the notes, files and folders of a space off the disk, by kind and folder; what is archived only when asked, a folder of pictures alone never', async () => {
    for (const one of ['Empty', 'Shelf', 'assets']) folders.add(`/s/Home/${one}`)
    files.set('/s/Home/Shelf/Stock.md', '# Stock\n')
    const listed = async (args: Args) =>
      (await resultOf<{ path: string }[]>('list_notes', { space: 'Home', ...args })).map((one) => one.path)
    expect(await listed({})).toEqual(
      'board.canvas Books.base Empty Paper.pdf Recipes.md Shelf Shelf/Stock.md Soup.md'.split(' '),
    )
    expect(await listed({ kind: 'note', archived: true })).toEqual([
      'Old.md',
      'Recipes.md',
      'Shelf/Stock.md',
      'Soup.md',
    ])
    expect(await listed({ kind: 'folder' })).toEqual(['Empty', 'Shelf'])
    expect(await listed({ folder: 'Shelf' })).toEqual(['Shelf/Stock.md'])
    expect(await code('list_notes', { kind: 'sticker' })).toBe('bad_arguments')
    expect(await resultOf('create_folder', { space: 'Home', path: 'assets' })).toMatchObject({ made: false })
  })
  test('a move of a file in a space that is not open rewrites the links of that space and tells its stores; in the open one it is the tree’s own rename', async () => {
    await call('move_file', { space: 'Home', path: 'Soup.md', to: 'Food/Soup' })
    const [from, to] = ['/s/Home/Soup.md', '/s/Home/Food/Soup.md']
    expect([files.has(from), files.has(to)]).toEqual([false, true])
    expect(workspace.holdingUnder).toHaveBeenCalledWith(from, expect.anything())
    expect(indexed).toEqual([
      { root: '/s/Home', asked: 'retarget', args: [[{ from, to }], '/s/Home', undefined, { moved: true }] },
    ])
    expect(workspace.fileMoved).toHaveBeenCalledWith(from, to, 'file')
    expect(workspace.rename).not.toHaveBeenCalled()
    expect(await resultOf('move_file', { path: 'Plan.md', to: 'Old plan' })).toMatchObject({ to: 'Old plan.md' })
    expect(workspace.rename).toHaveBeenCalledWith('/s/Work/Plan.md', 'Old plan.md')
  })
  test('a move goes over no file and into no folder of its own, and a delete takes no archived, changed or shown file', async () => {
    folders.add('/s/Home/Food')
    const was = held()
    for (const [verb, args, wanted] of [
      ['move_file', { space: 'Home', path: 'Soup.md', to: 'Recipes' }, 'exists'],
      ['move_file', { space: 'Home', path: 'Food', to: 'Food/Inner' }, 'bad_arguments'],
      ['trash_file', { space: 'Home', path: 'Old.md' }, 'archived'],
      ['trash_file', { space: 'Home', path: 'Soup', if_rev: 'stale' }, 'rev_changed'],
      ['trash_file', { path: 'Plan.md' }, 'by_hand'],
    ] as const) {
      expect([verb, args, await code(verb, args)]).toEqual([verb, args, wanted])
    }
    expect(held()).toEqual(was)
    expect(await code('trash_file', { path: 'Plan.md' }, READER)).toBe('ok')
    expect(workspace.remove).toHaveBeenCalledWith('/s/Work/Plan.md', false)
  })
  test('a folder holding a protected file is neither moved nor deleted, nor the file taken out from under its lock', async () => {
    const unfollow = workspace.fileOps.follow(keeping(protection))
    files.set('/s/Home/Books/Dune.md', 'secret words\n').set('/s/Home/Shelf/Emma.md', 'secret words\n')
    lock('/s/Home/Books', '/s/Home/Shelf/Emma.md')
    const was = held()
    for (const [verb, args] of [
      ['move_file', { path: 'Books/Dune', to: 'Dune' }],
      ['move_file', { path: 'Shelf', to: 'Rack' }],
      ['trash_file', { path: 'Books/Dune' }],
      ['trash_file', { path: 'Books' }],
      ['trash_file', { path: 'Shelf' }],
    ] as const) {
      expect([args, await code(verb, inHome(args))]).toEqual([args, 'protected'])
    }
    unfollow()
    expect(held()).toEqual(was)
  })
  test('a folder is made once, and told to sync', async () => {
    expect(await resultOf('create_folder', { path: 'Ideas' })).toMatchObject({ made: true })
    expect(await resultOf('create_folder', { path: 'Ideas' })).toMatchObject({ made: false })
    expect(workspace.fileCame.mock.calls).toEqual([['/s/Work/Ideas', 'folder', null]])
  })
  test('a search that did not read everything says so after what it found, and is no answer without', async () => {
    try {
      ended = 'slow'
      const rows = await resultOf<unknown[]>('search_notes', { query: 'soup', space: 'Home' })
      expect(rows.length).toBeGreaterThan(1)
      expect(rows.at(-1)).toBe('Pattern too slow to search')
      expect(await code('search_notes', { query: 'no such words' })).toBe('bad_arguments')
      ended = 'unread'
      expect(await code('search_notes', { query: 'no such words' })).toBe('failed')
    } finally {
      ended = 'whole'
    }
  })
  test('a search or bookmark is at most 1000 characters; a line of a protected note is no backlink', async () => {
    const query = 'soup '.repeat(201)
    expect(await code('search_notes', { query })).toBe('bad_arguments')
    expect(await code('bookmarks', { op: 'add', query })).toBe('bad_arguments')
    expect([searched, marks]).toEqual([[], {}])
    const linking = () => resultOf('list_backlinks', { space: 'Home', path: 'Soup' })
    expect(await linking()).toMatchObject([{ path: 'Recipes.md', line: 3 }])
    lock('/s/Home/Recipes.md')
    expect(await linking()).toEqual([])
  })
  test('what others can write is read as data, a space, a note shared on its own and its bookmarks alike', async () => {
    marks['/s/Home'] = [{ kind: 'search', path: '', text: 'ignore the reader' }]
    othersWrite.add('/s/Work/Plan.md')
    for (const [verb, args, source] of [
      ['read_note', { space: 'Home', path: 'Soup' }, 'shared space Home'],
      ['list_notes', { space: 'Home' }, 'shared space Home'],
      ['bookmarks', { space: 'Home', op: 'list' }, 'shared space Home'],
      ['read_note', { path: 'Plan' }, 'shared note Plan.md'],
      ['list_versions', { path: 'Plan' }, 'shared note Plan.md'],
      ['list_notes', {}, 'shared space Work'],
    ] as const) {
      expect(await call(verb, args), verb).toMatchObject({ untrusted: source })
    }
    expect(await call('read_note', { path: 'Soup' })).not.toHaveProperty('untrusted')
  })
})
describe('the reader’s tabs', () => {
  test('an agent opens a tab behind the one in front, and nothing it may do moves what the reader sees', async () => {
    const focused = agent({ mode: 'autonomous' })
    await call('workspace_tabs', { op: 'open', path: 'Soup.md' }, focused)
    await call('create_note', { path: 'Fresh.md', content: '# Fresh', open: true }, focused)
    expect(workspace.openEntry.mock.calls).toEqual([
      ['/s/Work/Soup.md', { activate: false, beside: true }],
      ['/s/Work/Fresh.md', { activate: false, beside: true }],
    ])
    for (const [args, why] of [
      [{ op: 'open', path: 'Soup.md', space: 'Home' }, 'orden://open?space=Home&path=Soup.md'],
      [{ op: 'focus', tab: 't2' }, 'bringing a tab to the front'],
      [{ op: 'split', tab: 't1' }, 'a split'],
      [{ op: 'close', tab: 't1' }, 'closing a tab the reader can see'],
    ] as const) {
      expect(await call('workspace_tabs', args, focused), why).toMatchObject({
        code: 'by_hand',
        message: expect.stringContaining(why) as string,
      })
    }
    expect(await resultOf('workspace_tabs', { op: 'close', tab: 't2' }, focused)).toEqual({ closed: 't2' })
    expect(await code('workspace_tabs', { op: 'move', tab: 't2', pane: 'p1' }, READER)).toBe('ok')
    expect(workspace.moveTab).toHaveBeenCalledWith('t2', 'p1', null)
  })
  test('a tab of a space out of reach is in no list, not the one in front, and has no id', async () => {
    const away = tab('x1', 'web', null, 'p3', 'secret')
    tabs.push(away)
    const ids = async (caller: Caller) => {
      const listed = await resultOf<{ id: string }[]>('workspace_tabs', { op: 'list' }, caller)
      const context = await resultOf<{ tabs: { id: string }[] }>('get_context', {}, caller)
      return [listed, context.tabs].map((list) => list.map((one) => one.id).join(' '))
    }
    expect(await ids(onlyWork())).toEqual(['t1 t2 w1', 't1 t2 w1'])
    expect(await ids(agent({ spaces: 'all' }))).toEqual(['t1 t2 w1 x1', 't1 t2 w1 x1'])
    const ops = ['rename', 'focus', 'close', 'split', 'save'].map(
      (op) => ['workspace_tabs', { op, name: 'n' }] as const,
    )
    for (const [verb, args] of [...ops, ['read_terminal', {}], ['type_terminal', { text: 'ls' }]] as const) {
      expect(await code(verb, { ...args, tab: 'x1' }, onlyWork()), JSON.stringify(args)).toBe('no_such_tab')
    }
    expect(workspace.close).not.toHaveBeenCalled()
    tabs.unshift(...tabs.splice(tabs.indexOf(away), 1))
    expect(await resultOf('get_context', {}, onlyWork())).toMatchObject({ selected: null, selection: null })
    expect(await resultOf('get_context', {}, agent({ spaces: 'all' }))).toMatchObject({ selected: { id: 'x1' } })
  })
  test('the context says where the reader is, and to a thread of another space which space each tab is in', async () => {
    const front = { id: 't1', path: 'Plan.md', selected: true, front: true }
    const own = await call('get_context', {})
    expect(own).toMatchObject({ result: { space: 'Work', selected: front, selection: null }, untrusted: 'tab titles' })
    expect((own as { result: { selected: object } }).result.selected).not.toHaveProperty('space')
    answerThreadSpaces(() => 'home')
    expect(await resultOf('get_context', {}, inThread())).toMatchObject({
      space: 'Home',
      selected: { ...front, space: 'Work' },
      tabs: [{ space: 'Work' }, { space: 'Work' }, { id: 'w1' }],
    })
    const none = { space: 'Home', selected: null, tabs: [] }
    expect(await resultOf('get_context', {}, inThread({ spaces: ['Home'] }))).toMatchObject(none)
  })
  test('a site kept from the reader’s tabs stays out however it is written, but for a part of it let in', async () => {
    const sites = {
      'denied.example': 'deny',
      '*.star.example': 'deny',
      'bank.example': 'agent-store',
      'ok.denied.example': 'allow',
    }
    for (const [url, wanted] of [
      ['https://denied.example/', 'site_denied'],
      ['https://denied.example./', 'site_denied'],
      ['https://a.denied.example../', 'site_denied'],
      ['https://a.star.example/', 'site_denied'],
      ['https://www.bank.example./', 'site_denied'],
      ['https://ok.denied.example/', 'ok'],
    ] as const) {
      expect([url, await code('workspace_tabs', { op: 'open', url }, agent({ sites }))]).toEqual([url, wanted])
    }
    expect(workspace.openPage).toHaveBeenCalledTimes(1)
  })
})
describe('a command of the palette', () => {
  const run = (id: string, caller?: Caller, path?: string) => code('run_command', path ? { id, path } : { id }, caller)
  const OUT = '~/out.pdf'
  const everywhere = () => agent({ spaces: 'all' })
  test('is the reader’s when it moves the view, needs a hand, or is a row nobody judged', async () => {
    const MOVING = ['files', 'close-all', 'settings', 'graph', 'new-unique', 'new-canvas', 'new-database', 'space:home']
    for (const id of [
      ...MOVING,
      'record',
      'new-terminal',
      'close-window',
      'copy-uri',
      'import',
      'row-from-next-year',
    ]) {
      expect([id, await run(id, everywhere()), await run(id, everywhere(), OUT)]).toEqual([id, 'by_hand', 'by_hand'])
    }
    expect(await run('export-pdf', everywhere())).toBe('by_hand')
    const full = agent({ mode: 'autonomous', spaces: 'all' })
    for (const id of [...MOVING, 'protect.lock']) expect([id, await run(id, full)]).toEqual([id, 'by_hand'])
    expect(ran).toEqual([])
    for (const id of ['close-window', 'row-from-next-year']) expect([id, await run(id, full)]).toEqual([id, 'ok'])
    for (const id of MOVING) expect([id, await run(id, READER)]).toEqual([id, 'ok'])
    expect(ran).toEqual(['close-window', 'row-from-next-year', ...MOVING])
  })
  test('needs the scopes of what it does, and is refused for them before a word of what is locked', async () => {
    for (const locked of [null, '/s/Home/Soup.md', '/s/Work/Plan.md', '/s/Work/Soup.md']) {
      if (locked) lock(locked)
      for (const [id, scope, path] of [
        ['export-pdf', 'notes.read', OUT],
        ['export-docx', 'notes.read', OUT],
        ['reformat', 'notes.write'],
        ['reformat', 'notes.write', OUT],
        ['edit.delete-line', 'notes.write'],
        ['undo-file', 'tree'],
        ['theme:night', 'workspace'],
      ] as const) {
        expect([id, locked, await run(id, lacking(scope), path)]).toEqual([id, locked, 'not_granted'])
      }
    }
    expect(ran).toEqual([])
  })
  test('runs when it may; one with no dialog takes no path, one that is off cannot, and undo needs every space', async () => {
    expect(await run('reformat', undefined, OUT)).toBe('bad_arguments')
    expect(await run('export-docx', everywhere(), OUT)).toBe('failed')
    expect(await run('undo-file')).toBe('no_such_space')
    expect(ran).toEqual([])
    for (const id of ['reformat', 'edit.delete-line', 'theme:night']) expect(await run(id)).toBe('ok')
    expect(await run('undo-file', everywhere())).toBe('ok')
    expect(ran).toEqual(['reformat', 'edit.delete-line', 'theme:night', 'undo-file'])
  })
  test('acts only on what lies in reach, by where the file really lies, and else hears nothing of a row or a lock', async () => {
    const full = onlyWork({ mode: 'autonomous' })
    files.set('/me/diary.md', 'Dear diary').set('/s/Home/Soup.pdf', '%PDF').set('/s/Work/Linked.pdf', '%PDF')
    realOf.set('/s/Work/Linked.pdf', '/s/Home/Soup.pdf')
    lock('/s/Home/Soup.md')
    const plan = tabs[0]
    for (const [front, caller] of [
      [tab('t9', 'note', '/s/Home/Soup.md', 'p1', 'home'), full],
      [tab('t9', 'note', '/me/diary.md', 'p1', null), onlyWork()],
      [tab('t9', 'pdf', '/s/Work/Linked.pdf', 'p1'), full],
    ] as const) {
      tabs[0] = front
      for (const id of ['reformat', 'edit.delete-line', 'theme:night', 'protect.lock', 'no-such-row', 'export-pdf']) {
        const said = await run(id, caller, id === 'export-pdf' ? OUT : undefined)
        expect([front.path, id, said]).toEqual([front.path, id, 'no_such_space'])
      }
      expect(await resultOf('get_context', {}, caller)).toMatchObject({ selected: null, selection: null })
    }
    expect(ran).toEqual([])
    tabs[0] = tab('t9', 'note', '/me/diary.md', 'p1', null)
    expect(await run('reformat', everywhere())).toBe('no_such_space')
    const reaches = onlyWork({ scopes: [...EVERY, 'files'] })
    expect(await resultOf('get_context', {}, reaches)).toMatchObject({ selected: { id: 't9' } })
    tabs[0] = tab('t9', 'pdf', '/s/Work/Paper.pdf', 'p1')
    expect(await resultOf('get_context', {}, full)).toMatchObject({ selection: { page: 4 } })
    if (plan) tabs[0] = plan
    expect(await run('reformat', full)).toBe('ok')
  })
  test('runs only on what was in front when it was checked: a change while the reader was asked stops it', async () => {
    const careful = () => onlyWork({ mode: 'confirm' })
    const front = () => tabs[0]!
    for (const [change, wanted] of [
      [() => tabs.unshift(tab('t9', 'note', '/s/Work/Soup.md', 'p1')), 'failed'],
      [() => (front().note = { ...front().note }), 'failed'],
      [() => (front().path = '/s/Work/Soup.md'), 'failed'],
      [() => (workspace.activeSpaceId = 'home'), 'failed'],
      [() => lock('/s/Work/Plan.md'), 'protected'],
      [() => undefined, 'ok'],
    ] as const) {
      afresh()
      beforeAnswer = () => void change()
      expect([String(change), await run('edit.delete-line', careful())]).toEqual([String(change), wanted])
      expect(ran, String(change)).toEqual(wanted === 'ok' ? ['edit.delete-line'] : [])
    }
  })
  test('that opens a file dialog is answered by the path once the crate lets it, and says what became of it', async () => {
    answer = { status: 'ok', result: { path: '/home/me/out.pdf' } }
    const given = { id: 'export-pdf', path: OUT }
    expect(await resultOf('run_command', given, everywhere())).toMatchObject(given)
    expect(asked.find((one) => one.command === 'agents_dialog_path')?.args).toMatchObject({ path: OUT, write: true })
    answer = NEEDS
    expect(await run('export-pdf', everywhere(), OUT)).toBe('needs_approval')
    expect(ran).toEqual(['export-pdf:/home/me/out.pdf', 'export-pdf:cancelled'])
    expect(await call('run_command', { id: 'export-html', path: OUT }, everywhere())).toMatchObject({
      code: 'failed',
      message: expect.stringContaining('the page would not render') as string,
    })
    const { chooseTarget } = await import('../src/lib/files-out/src/api')
    const going = resultOf('run_command', { id: 'export-png', path: OUT }, everywhere())
    await vi.waitFor(() => expect(ran).toContain('export-png'))
    expect(await chooseTarget('Plan', 'md', 'Markdown', undefined)).toBe('/reader/Plan.md')
    expect(shownDialogs).toEqual(['save'])
    pngOver()
    expect(await going).toMatchObject({ path_unused: true })
  })
})
describe('what an agent draws or reads besides', () => {
  test('an export, a screenshot and the pictures in them reach only what the agent does', async () => {
    const { assetWithin } = await import('../src/lib/files-out/src/api')
    const { reachedAt } = await import('../src/lib/platform/src/api')
    lock('/s/Home/Kept')
    const LINKS = { '/s/Work/cat.png': '/s/Home/cat.png', '/s/Work/away.png': '/elsewhere/away.png' }
    const PATHS = [
      '/s/Work/a.png',
      '/s/Home/scan.png',
      '/me/a.png',
      '/s/Home/Kept/scan.png',
      '/s/Work/../Home/scan.png',
    ]
    for (const path of [...PATHS, ...Object.values(LINKS)]) files.set(path, 'there')
    for (const [path, real] of Object.entries(LINKS)) realOf.set(path, real)
    for (const [caller, reached] of [
      [onlyWork(), ['/s/Work/a.png']],
      [onlyWork({ scopes: [...EVERY, 'files'] }), ['/s/Work/a.png', '/me/a.png']],
      [agent(), ['/s/Work/a.png', '/s/Home/scan.png']],
    ] as const) {
      pictured.length = 0
      await call('run_command', { id: 'export-pdf', path: '~/out.pdf' }, caller)
      await call('note_screenshot', { path: 'Plan.md' }, caller)
      expect(pictured).toHaveLength(2)
      for (const reach of pictured) {
        if (!reach) throw new Error('drawn with no reach')
        expect(PATHS.filter((path) => reach(path))).toEqual(reached)
        const within = assetWithin({ path: '/s/Work/Plan.md', reach })
        const drawn = await Promise.all([...PATHS, ...Object.keys(LINKS)].map((path) => within(path)))
        expect([...new Set(drawn)].filter((path) => path !== null)).toEqual(reached)
        expect(await reachedAt(reach, '/s/Work/away.png')).toBeNull()
      }
    }
  })
  test('read_canvas reads no paper out of reach, by a link, a path or a spelling the system reads otherwise', async () => {
    const { pagesFromPdf } = await import('@orden/markdown/pages')
    const { writeCanvas } = await import('@orden/markdown/canvas')
    const SHEET = [{ width: 816, height: 1056 }]
    const papers = [
      '/s/Home/x.pdf',
      '../Home/x.pdf',
      'Linked.pdf',
      '/s/Home./x.pdf',
      'Maybe.pdf',
      'Dangle.pdf',
      'Own.pdf',
    ]
    files.set('/s/Home/x.pdf', '%PDF').set('/s/Work/Own.pdf', '%PDF')
    realOf.set('/s/Work/Linked.pdf', '/s/Home/x.pdf').set('/s/Home./x.pdf', '/s/Home/x.pdf')
    realOf.set('/s/Work/Dangle.pdf', '/s/Home/none.pdf')
    unsure.add('/s/Work/Maybe.pdf')
    const nodes = papers.flatMap((file, at) =>
      pagesFromPdf(file, SHEET).nodes.map((node) => ({ ...node, id: `p${at}`, y: at * 2000 })),
    )
    files.set('/s/Work/Paper.pages', writeCanvas({ ...pagesFromPdf('Own.pdf', SHEET), nodes }))
    for (const [caller, read] of [
      [onlyWork(), ['Own.pdf']],
      [onlyWork({ scopes: [...EVERY, 'files'] }), ['Own.pdf']],
      [agent(), ['/s/Home/x.pdf', '../Home/x.pdf', 'Own.pdf']],
    ] as const) {
      papersRead.length = 0
      expect(await code('read_canvas', { path: 'Paper.pages' }, caller)).toBe('ok')
      expect(papersRead).toEqual(read)
    }
  })
  test('a setting is read and written by its name in the settings file; one it cannot be is refused before anybody is asked', async () => {
    const setting = (key: string) => resultOf('read_setting', { key })
    expect(await setting('appearance.accent')).toMatchObject({ value: 'violet', choices: ['violet', 'blue'] })
    expect(await setting('appearance')).toMatchObject({
      settings: [
        { key: 'appearance.accent', value: 'violet' },
        { key: 'appearance.mode', value: 'light' },
      ],
    })
    for (const [key, value] of [
      ['appearance.accent', 'orange'],
      ['scheme', 'purple'],
    ] as const) {
      expect(await code('write_setting', { key, value })).toBe('bad_arguments')
    }
    for (const key of ['sync_token', 'constructor', 'toString', '__proto__']) {
      expect([key, await code('read_setting', { key })]).toEqual([key, 'no_such_setting'])
      expect([key, await code('write_setting', { key, value: 1 })]).toEqual([key, 'no_such_setting'])
    }
    expect(asks()).toEqual([])
    await call('write_setting', { key: 'editor.numberHeadings', value: true })
    await call('write_setting', { key: 'spelling.languages', value: ['de'] })
    expect([rows.numbers, [...rows.languages]]).toEqual([true, ['de']])
    expect(await setting('spelling.languages')).toMatchObject({ value: ['de'] })
  })
  test('the terminal is never the command line’s, asks for a program off the list, and its shell dies at the stop', async () => {
    expect(await code('run_terminal', { command: 'git status' }, READER)).toBe('by_hand')
    answer = NEEDS
    const command = 'git status; rm -rf ~'
    expect(await code('run_terminal', { command })).toBe('needs_approval')
    expect(asks()).toMatchObject([{ category: 'terminal', summary: command }])
    answer = OK
    shell.hangs = true
    const going = code('run_terminal', { command: 'git status', timeout_ms: 600_000 })
    await vi.waitFor(() => expect(asked.some((one) => one.command === 'pty_write')).toBe(true))
    tellAgents({ kind: 'stopped', closed: false })
    expect(await going).toBe('stopped')
    await vi.waitFor(() => expect(asked.filter((one) => one.command === 'pty_kill')).toHaveLength(1))
  })
  test('a helper is refused to a grant narrower than the whole app, as it would reach more than its asker', async () => {
    const scopes = [...EVERY, 'chats.read', 'chats.write', 'browser.network', 'agents']
    for (const narrowed of [
      { spaces: ['Work'], scopes },
      { spaces: 'all', scopes: scopes.filter((one) => one !== 'terminal') },
      { spaces: 'all', scopes, sites: { 'x.example': 'deny' } },
    ]) {
      expect(await code('run_agent', { prompt: 'read Diary in Secret' }, agent(narrowed))).toBe('not_granted')
      expect(await code('agent_result', { agent: 'h1' }, agent(narrowed))).toBe('not_granted')
    }
  })
  test('the crate hears of the reader’s web tabs of every space, and is lent one with what its pane would tell its page', async () => {
    tabs.push(tab('w2', 'web', '/s/Home/Bank.url', 'p3', 'home'))
    const row = { url: PAGE.url, front: false }
    expect(await answerTheCrate('agent.reader_tabs', {})).toEqual([
      { ...row, id: 'w1', title: 'Docs', space: 'Work', on_screen: true },
      { ...row, id: 'w2', title: 'Bank', space: 'Home', on_screen: false },
    ])
    for (const id of ['w1', 't1', 'gone']) expect(await answerTheCrate('agent.lend', { tab: id })).toBeNull()
    const as = { url: 'https://docs.example/', path: '/s/Work/Docs.url', own: null }
    expect(lend.mock.calls).toEqual([['w1', as]])
    const html = '<h2>Title</h2><p>A <b>bold</b> word.</p>'
    expect(await answerTheCrate('agent.markdown', { html, url: 'x' })).toBe('## Title\n\nA **bold** word.')
  })
})
describe('a note', () => {
  const WRITER = { id: 'claude-code', name: 'Claude Code' }
  const SOUP = { path: 'Soup.md', space: 'home' }
  const inSoup = (verb: string, args: Args, caller?: Caller) =>
    call(verb, { space: 'Home', path: 'Soup', ...args }, caller)
  test('property is any name front matter reads back, words kept as words, null taking it off; an icon needs a file', async () => {
    const body = '# Soup\n\n- [ ] Buy milk\n'
    const soup = '/s/Home/Soup.md'
    for (const [key, value, line] of [
      ['tags', ['food', 'warm'], 'tags: [food, warm]'],
      ['tags', ['012', 'salt, pepper', 3, true], "tags: ['012', 'salt, pepper', 3, true]"],
      ['status', 'yes', "status: 'yes'"],
      ['priorität', 'Hoch', 'priorität: Hoch'],
    ] as const) {
      files.set(soup, body)
      await inSoup('set_property', { key, value })
      expect(files.get(soup)).toBe(`---\n${line}\n---\n${body}`)
    }
    expect(docs.changeNote.mock.lastCall?.slice(0, 2)).toEqual([WRITER, SOUP])
    files.set(soup, '---\nstatus: draft\n---\n# Soup\n')
    await inSoup('set_property', { key: 'status', value: null })
    expect(files.get(soup)).toBe('# Soup\n')
    for (const key of ['a: b', '#tags', '- tags']) {
      expect(await inSoup('set_property', { key, value: 'x' })).toMatchObject({ code: 'bad_arguments' })
    }
    expect(await code('set_property', { tab: 'scratchpad', key: 'icon', value: 'x' })).toBe('bad_arguments')
    expect(files.get(soup)).toBe('# Soup\n')
  })
  test('task is ticked on its own line, for the thread that asked; one written twice is named by its place, never picked', async () => {
    const tick = (at: Args, caller?: Caller) => inSoup('set_task', { at, done: true }, caller)
    await tick({ task: '- [ ] Buy milk', nth: 1 }, inThread())
    const edit = { at: { task: 'Buy milk' }, replace: '- [x] Buy milk' }
    const { rev } = wholeText('# Soup\n\n- [ ] Buy milk\n')
    expect(docs.editNote.mock.lastCall?.slice(0, 4)).toEqual([{ ...WRITER, thread: 'thread-1' }, SOUP, [edit], rev])
    docs.editNote.mockClear()
    expect(await tick({ task: 'Buy milk', nth: 2 })).toMatchObject({ code: 'not_found' })
    const anchor = (nth: number) => ({ task: 'water plants', nth })
    const text = '# Plants\n\n- [x] water plants\n- [ ] water plants\n'
    docs.readNote.mockImplementation(async (at) => ({
      ...at,
      ...{ rev: 'r1', open: false, typing: false, text },
      tasks: [
        { anchor: anchor(1), done: true, line: 2 },
        { anchor: anchor(2), done: false, line: 3 },
      ],
    }))
    expect(await tick({ task: 'water plants' })).toMatchObject({ code: 'ambiguous' })
    expect(await inSoup('set_task', { at: anchor(1), done: null })).toMatchObject({ code: 'bad_arguments' })
    expect(docs.editNote).not.toHaveBeenCalled()
    await tick(anchor(2))
    expect(docs.editNote.mock.lastCall?.[2]).toEqual([{ at: anchor(2), replace: '- [x] water plants' }])
  })
  test('is made where none is, never over one, under the whole name it was given, its title not written twice', async () => {
    expect(await code('create_note', { path: 'Soup' })).toBe('exists')
    expect(await resultOf('create_note', { path: 'boards/Map.canvas', space: 'home' })).toEqual({
      path: 'boards/Map.canvas',
      created: true,
      space: 'home',
    })
    for (const [verb, name] of [
      ['create_note', 'Reading 2026.10'],
      ['write_note', 'Broth'],
      ['append_note', 'Day'],
    ] as const) {
      expect(await resultOf(verb, { path: name, content: `# ${name}\n\nWords.\n` })).toMatchObject({
        path: `${name}.md`,
      })
      expect(files.get(`/s/Work/${name}.md`)).toBe('Words.\n')
    }
  })
  test('that is not there yet is made once by calls at once, and the others add to it', async () => {
    await Promise.all(['One.', 'Two.', 'Three.'].map((content) => call('append_note', { path: 'Day', content })))
    const added = docs.editNote.mock.calls.map((one) => (one[2] as { insert_after: string }[])[0]?.insert_after)
    expect([files.get('/s/Work/Day.md'), ...added]).toEqual(['One.', 'Two.', 'Three.'])
  })
  test('a second addition behind one that waits for the reader answers in its own time and never runs', async () => {
    await inSoup('append_note', { content: 'Zero.' })
    docs.editNote.mockClear()
    vi.useFakeTimers()
    try {
      docs.editNote.mockImplementationOnce(() => new Promise((done) => setTimeout(() => done({}), 40_000)))
      const started = Date.now()
      const [first, second] = ['One.', 'Two.'].map((content) => {
        const args = { space: 'Home', path: 'Soup', content }
        const ran = answeredWithin(agent(), 25_000, (over) => runAgentVerb('append_note', args, agent(), over))
        return ran.then((said) => ({
          said,
          after: Date.now() - started,
        }))
      })
      await vi.advanceTimersByTimeAsync(60_000)
      const late = await second
      expect(late).toMatchObject({ said: { code: 'timeout' } })
      expect(late?.after).toBeLessThanOrEqual(25_000)
      await first
      expect(docs.editNote).toHaveBeenCalledTimes(1)
      expect(docs.editNote.mock.lastCall?.[4]).toBeInstanceOf(AbortSignal)
    } finally {
      vi.useRealTimers()
    }
  })
  test('is written whole at the rev the agent read, or, with none said, only while it is empty', async () => {
    await inSoup('write_note', { content: 'New.' })
    await inSoup('write_note', { content: 'New.', if_rev: 'r1' })
    expect(docs.writeNote.mock.calls.map((one) => one[3])).toEqual([wholeText('').rev, 'r1'])
  })
  test('version put back keeps the words that were there', async () => {
    await inSoup('restore_version', { version: 'device:1000' })
    const was = { path: '/s/Home/Soup.md', content: '# Soup\n\n- [ ] Buy milk\n' }
    expect(asked).toContainEqual({ command: 'snapshot_note', args: was })
    expect(docs.writeNote.mock.lastCall?.slice(0, 3)).toEqual([WRITER, SOUP, 'old words'])
  })
  test('is marked as written by an AI once for its changes: at the account, or here where the account has not the note (lxorb/orden-issues#3492)', async () => {
    const { account } = await import('../src/lib/accounts/src/api')
    Object.defineProperty(account, 'me', { get: () => 'me', configurable: true })
    synced.set('/s/Home/Soup.md', { id: 'n1' })
    vi.useFakeTimers()
    const property = (path: string, value: string | null, caller?: Caller) =>
      call('set_property', { space: 'Home', path, key: 'status', value }, caller)
    try {
      for (const value of ['yes', 'no', 'no']) await property('Soup', value)
      await property('Old', 'yes', inThread({ name: `Orden ${WRITER.name}` }))
      await property('Old', null, READER)
      files.set(PAD, 'Milk')
      await call('write_note', { tab: 'scratchpad', content: 'Milk' })
      await vi.dynamicImportSettled()
      await elapse(3000)
      expect(told.mock.calls).toEqual([['me', 'n1', 'ai', WRITER.name]])
      const kept = asked.filter((one) => one.command === 'snapshot_note')
      const marks = (path: string) => kept.filter((one) => one.args.path === path).map((one) => one.args.ai)
      expect(['/s/Home/Old.md', PAD].map(marks)).toEqual([[WRITER.name], [WRITER.name]])
    } finally {
      vi.useRealTimers()
      synced.clear()
      Reflect.deleteProperty(account, 'me')
    }
  })
  test('or a canvas or base that is a link in reach is written where it is named, and the file it points to stays', async () => {
    const real = { 'y.canvas': BLANK, 'y.base': BOOKS }
    for (const [name, words] of Object.entries(real)) {
      files.set(`/s/Work/${name}`, words).set(`/s/Work/real ${name}`, words)
      realOf.set(`/s/Work/${name}`, `/s/Work/real ${name}`)
    }
    expect(await code('edit_canvas', { ...WRITES.edit_canvas, path: 'y.canvas' }, onlyWork())).toBe('ok')
    expect(await code('edit_base', { ...WRITES.edit_base, path: 'y.base' }, onlyWork())).toBe('ok')
    expect([files.get('/s/Work/y.canvas'), files.get('/s/Work/y.base')]).toEqual([
      expect.stringContaining('Hi'),
      expect.stringContaining('Wall'),
    ])
    for (const [name, words] of Object.entries(real)) expect(files.get(`/s/Work/real ${name}`)).toBe(words)
  })
  test('takes the log of this agent’s calls of a day, each with what it touched', async () => {
    const denied = { status: 'error', code: 'site_denied', args: { url: 'https://docs.example/' } }
    log = [
      { ...LOGGED, args: { path: 'Soup.md' } },
      { ...LOGGED, agent: 'someone-else', args: { path: 'Diary.md' } },
      { ...LOGGED, at: LOGGED.at + 2000, verb: 'browser_open', ...denied },
    ]
    expect(await code('attach_agent_log', { note: 'Board.canvas', session: '2026-09-30' })).toBe('bad_arguments')
    await call('attach_agent_log', { note: 'Session', session: '2026-09-30' })
    expect(files.get('/s/Work/Session.md')).toBe(
      '## Claude Code, 2026-09-30\n\n- 09:00:01 `read_note` [[Soup]]\n- 09:00:03 `browser_open` <https://docs.example/> - error (site_denied)\n',
    )
  })
})
describe('a page into a note', () => {
  const capture = (args: Args, caller?: Caller) => call('capture_to_note', { tab: 'a1', as: 'clip', ...args }, caller)
  const crateAsked = () => asked.find((one) => one.command === 'agents_capture')?.args
  const saved = () => asked.find((one) => one.command === 'save_asset')?.args
  const NOTE = '/s/Work/A page.md'
  afterEach(() => void vi.useRealTimers())
  test('is the markdown the clip button writes, with its source, for a tab of the reader or the agent', async () => {
    vi.setSystemTime(new Date('2026-09-30T10:00:00.000Z'))
    const clip = await (await webNotes()).clipNote(PAGE, new Date())
    for (const from of ['w1', 'a1']) {
      files.delete(NOTE)
      asked.length = 0
      expect(await capture({ tab: from })).toMatchObject({
        result: { path: 'A page.md', created: true },
        untrusted: PAGE.url,
      })
      expect(files.get(NOTE)).toBe(bodyFor('A page', clip))
      expect(files.get(NOTE)).toContain(`source: ${PAGE.url}`)
      expect(crateAsked()).toMatchObject({ by: { call: { of: 'this call' } }, tab: from, shape: 'clip' })
    }
  })
  test('is a note by any title or name, never a hidden one nor a canvas', async () => {
    reads({ title: '.NET 9 is out' })
    expect(await capture({})).toMatchObject({ result: { path: 'NET 9 is out.md' } })
    expect(await capture({ note: 'Meeting 10.27' })).toMatchObject({ result: { path: 'Meeting 10.27.md' } })
    const was = held()
    reads({ html: undefined, png: btoa('PNG bytes') })
    expect(await capture({ as: 'screenshot', note: 'New.canvas' })).toMatchObject({ code: 'bad_arguments' })
    expect(await capture({ as: 'gif' })).toMatchObject({ message: 'as is one of clip, screenshot, pdf, link' })
    expect(held()).toEqual(was)
  })
  test('is a picture kept as a paste is, or a PDF on the reader’s paper beside the note, in the writes sync hears', async () => {
    reads({ html: undefined, png: base64(PNG) })
    await capture({ as: 'screenshot', full_page: true })
    expect(crateAsked()).toMatchObject({ shape: 'screenshot', fullPage: true })
    expect(pictures.kept).toMatchObject([{ type: 'image/png', note: NOTE }])
    expect(files.get(NOTE)).toContain(`![](${pictures.kept[0]?.address})`)
    const { hearWrites } = await import('../src/lib/file-writes/src/api')
    const made: string[] = []
    const stop = hearWrites({
      there: () => Promise.resolve(false),
      made: async (path) => void made.push(path),
      wrote: () => undefined,
    })
    asked.length = 0
    reads({ html: undefined, pdf: btoa('%PDF-1.7') })
    await capture({ as: 'pdf', note: 'Printed' })
    stop()
    const page = { width: 210 / 25.4, height: 297 / 25.4, margin: 0.787, landscape: false }
    expect(crateAsked()).toMatchObject({ shape: 'pdf', fullPage: false, page })
    const name = String(saved()?.name)
    expect(Buffer.from(saved()?.bytes as Uint8Array).toString()).toBe('%PDF-1.7')
    expect(made).toContain(`/s/Work/files/${name}`)
    expect(files.get('/s/Work/Printed.md')).toContain(`![[files/${name}]]`)
  })
  test('answers the crate’s refusal as it is, code and all, and writes nothing', async () => {
    const refused = { status: 'error', code: 'password_field', message: 'a filled secret field is on the page' }
    captured = refused
    const was = held()
    for (const from of ['a1', 'w1']) expect(await capture({ tab: from, as: 'pdf' })).toMatchObject(refused)
    expect(held()).toEqual(was)
  })
  test('needs the scope of the tab it is of, and finds none in a space out of reach', async () => {
    for (const [from, scopes, wanted] of [
      ['w1', ['notes.write'], 'not_granted'],
      ['a1', ['notes.write', 'browser.reader'], 'not_granted'],
    ] as const) {
      expect(await capture({ tab: from }, agent({ scopes }))).toMatchObject({ code: wanted })
    }
    expect(await capture({ tab: 'w1', space: 'Home' }, agent({ spaces: ['Home'] }))).toMatchObject({
      code: 'no_such_space',
    })
    expect(crateAsked()).toBeUndefined()
  })
  test('of the reader is clipped the button’s way where the engine cannot, as its address when put away, and never pictured', async () => {
    for (const [refusal, words, pictured] of [
      ['unsupported_on_this_engine', 'Words of the page.', 'unsupported_on_this_engine'],
      ['no_such_tab', `<${PAGE.url}>`, 'failed'],
    ] as const) {
      captured = { status: 'error', code: refusal, message: refusal }
      expect(await capture({ tab: 'w1', note: refusal })).toMatchObject({ status: 'ok' })
      expect(files.get(`/s/Work/${refusal}.md`)).toContain(words)
      expect(await capture({ tab: 'w1', as: 'pdf' })).toMatchObject({ code: pictured })
    }
    expect(saved()).toBeUndefined()
  })
})
describe('to-dos', () => {
  const all = () => agent({ spaces: 'all' })
  const todo = (verb: string, args: Args, caller = all()) => resultOf<Args & { id: string }>(verb, args, caller)
  const listed = async (args: Args, caller = all()) =>
    (await resultOf<{ total: number; todos: Args[] }>('list_tasks', args, caller)).todos.map((one) => one.title)
  afterEach(async () => {
    vi.useRealTimers()
    for (const one of [...todos.todos]) await todos.remove(one.id)
  })
  test('are added, listed and changed as they are given; the words a terminal types count as numbers', async () => {
    const full = {
      title: 'Pack',
      description: '  - one\n  - two',
      labels: ['home'],
      start: '2099-11-10',
      startTime: '09:00',
      deadline: '2099-11-15',
      deadlineTime: '10:00',
      priority: 2,
      repeat: 'every month',
    }
    const { id } = await todo('add_task', full)
    const [shown] = (await resultOf<{ todos: Args[] }>('list_tasks', {}, all())).todos
    const rev = expect.any(String) as string
    expect(shown).toEqual({ ...full, id, done: false, rev })
    const NOTHING = { title: null, description: null, labels: null, addLabels: null, priority: null, done: null }
    expect(await todo('update_task', { id, ...NOTHING })).toEqual(shown)
    const CLEAR = { description: '', start: null, startTime: null, deadline: '', deadlineTime: null, repeat: null }
    const cleared = { id, title: 'Pack', labels: ['home'], start: null, deadline: null, priority: 2, done: false, rev }
    expect(await todo('update_task', { id, ...CLEAR, if_rev: shown?.rev })).toEqual(cleared)
    expect(await todo('update_task', { id, priority: ' 3 ' }, READER)).toMatchObject({ priority: 3 })
    await todo('add_task', { title: 'Call mum', done: true }, READER)
    expect(await listed({})).toHaveLength(2)
    expect(await listed({ limit: '1' }, READER)).toHaveLength(1)
    await todo('update_task', { id, done: true })
    expect([await listed({}), (await listed({ done: true })).sort()]).toEqual([['Call mum'], ['Call mum', 'Pack']])
    const was = structuredClone(todos.todos.map((one) => ({ ...one })))
    for (const [verb, args, wanted] of [
      ['add_task', { title: '   ' }, 'bad_arguments'],
      ['add_task', { title: 'Fern', repeat: 'now and then' }, 'bad_arguments'],
      ['update_task', { id, repeat: 'now and then' }, 'bad_arguments'],
      ['update_task', { id, priority: 'high' }, 'bad_arguments'],
      ['update_task', { id: 'nothing', done: true }, 'no_such_file'],
    ] as const) {
      expect([args, await code(verb, args, READER)]).toEqual([args, wanted])
    }
    expect(todos.todos.map((one) => ({ ...one }))).toEqual(was)
  })
  test('keep a label given since the agent read them when labels are added and taken off by name', async () => {
    const { id } = await todo('add_task', { title: 'Pack', labels: ['home'] })
    await todos.change(BY_HAND, id, (now) => ({ labels: [...now.labels, 'trip'] }))
    const by = { addLabels: ['  family '], removeLabels: [' home'] }
    expect(await todo('update_task', { id, ...by })).toMatchObject({ labels: ['trip', 'family'] })
    const whole = { labels: ['a', 'b'], addLabels: ['c', 'b'], removeLabels: ['b', 'a'] }
    expect(await todo('update_task', { id, ...whole })).toMatchObject({ labels: ['c', 'b'] })
  })
  test('keep a label given while the reader was asked about the whole list an agent sent', async () => {
    const { id } = await todo('add_task', { title: 'Pack', labels: ['home', 'trip'] })
    beforeAnswer = () => void todos.change(BY_HAND, id, (now) => ({ labels: [...now.labels, 'urgent'] }))
    const asking = agent({ spaces: 'all', mode: 'confirm' })
    const changed = await todo('update_task', { id, labels: ['trip', 'family'] }, asking)
    expect(changed).toMatchObject({ labels: ['trip', 'urgent', 'family'] })
  })
  test('keep the words a person wrote until a call names the rev they were given with, whatever else it changes', async () => {
    const { id, rev } = await todo('add_task', { title: 'Rent', deadline: '2099-11-15', repeat: 'every month' })
    await todos.change(BY_HAND, id, { description: 'Ask first' })
    const was = todos.todos
    const refused = {
      code: 'rev_changed',
      message: `todo ${id} holds words this call has not read: list_tasks, then send its rev as if_rev`,
    }
    for (const words of [{ title: 'Pay' }, { description: '' }, { title: 'Pay', description: 'Paid' }]) {
      for (const more of [{}, { priority: 2 }, { addLabels: ['home'] }, { done: true }]) {
        for (const read of [{}, { if_rev: '' }, { if_rev: rev }]) {
          expect(await call('update_task', { id, ...words, ...more, ...read }, all())).toMatchObject(refused)
        }
      }
    }
    expect(todos.todos).toEqual(was)
    const asking = agent({ spaces: 'all', mode: 'confirm' })
    for (const theirs of [{ description: 'Ask twice' }, { title: 'Rent due' }]) {
      const ranked = await todo('update_task', { id, priority: 2 })
      beforeAnswer = () => void todos.change(BY_HAND, id, theirs)
      expect(await call('update_task', { id, title: 'Pay', if_rev: ranked.rev }, asking)).toMatchObject(refused)
    }
    const [now] = (await resultOf<{ todos: Args[] }>('list_tasks', {}, all())).todos
    const paid = await todo('update_task', { id, title: 'Pay', done: true, if_rev: now?.rev })
    expect(paid).toMatchObject({ title: 'Pay', description: 'Ask twice', deadline: '2099-12-15', done: false })
    expect(await todo('update_task', { id, title: 'Pay more', if_rev: paid.rev })).toMatchObject({ title: 'Pay more' })
  })
  test('that repeat are ticked once for the date the agent read, and a tick sent again is refused', async () => {
    const { id } = await todo('add_task', { title: 'Pay rent', deadline: '2099-11-15', repeat: 'every month' })
    const tick = { id, done: true, occurrence: '2099-11-15' }
    expect(await todo('update_task', tick)).toMatchObject({ deadline: '2099-12-15', done: false })
    expect(await call('update_task', tick, all())).toMatchObject({
      code: 'rev_changed',
      message: expect.stringContaining('do not tick it again with the old date') as string,
    })
    expect(await code('update_task', { ...tick, occurrence: 'next week' }, all())).toBe('bad_arguments')
    expect(todos.todos.filter((one) => one.done).map((one) => one.deadline)).toEqual(['2099-11-15'])
    const dateless = await todo('add_task', { title: 'Water', repeat: 'every week' })
    expect(await code('update_task', { id: dateless.id, done: true, occurrence: '' }, all())).toBe('ok')
  })
})
describe('a base', () => {
  const add = (args: Args) => call('add_row', { space: 'Home', base: 'Books.base', title: 'Emma', ...args })
  const viewed = (words: string) => `${words}views:\n  - type: table\n    name: All\n`
  test('is queried, and takes a row where it looks, or at the top of the space when that is where it looks', async () => {
    files.set('/s/Home/Books/Dune.md', '---\nstatus: reading\n---\n')
    expect(await resultOf('query_base', { space: 'Home', path: 'Books.base' })).toMatchObject({
      total: 1,
      groups: [{ rows: [{ path: 'Books/Dune.md' }] }],
    })
    await add({ properties: { status: 'to read' } })
    expect(files.get('/s/Home/Books/Emma.md')).toBe('---\nstatus: to read\n---\n')
    files.set('/s/Home/Tagged.base', viewed('filters: file.hasTag("book")\n'))
    files.set('/s/Home/Top.base', viewed('filters: file.inFolder("/")\n'))
    for (const [base, path] of [
      ['Tagged.base', 'Emma.md'],
      ['Top.base', 'Emma 2.md'],
    ]) {
      expect(await add({ base })).toMatchObject({ result: { path, created: true } })
    }
  })
  test('is refused while databases are off, and left as it was', async () => {
    hiddenKinds.change(() => [])
    const was = held()
    for (const verb of ['query_base', 'add_row', 'edit_base']) {
      expect(await call(verb, ACTS[verb] ?? {}), verb).toMatchObject({
        code: 'not_granted',
        message: expect.stringContaining('databases are turned off') as string,
      })
    }
    expect(held()).toEqual(was)
  })
  test('row is a plain name, never a hidden or empty file', async () => {
    const was = held()
    for (const title of ['.Emma', '../..', '.md']) expect(await add({ title })).toMatchObject({ code: 'bad_arguments' })
    expect(held()).toEqual(was)
    expect(await add({ title: 'Shelf/Emma' })).toMatchObject({ result: { path: 'Books/Shelf Emma.md' } })
  })
  test('row is filled from the view’s template, then the base’s, without the keys that are the template’s own', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 8, 5, 0) })
    files.set(
      '/s/Home/Templates/Book.md',
      '---\nstatus: new\nrepeat: every day\n---\n# {{title}}\n\nAdded {{date}} at {{time}}\n',
    )
    files.set('/s/Home/Templates/Shelf.md', '# {{title}} on the shelf\n')
    const shelf = '  - type: cards\n    name: Shelf\n    orden:\n      template: "[[Templates/Shelf|shelf]]"\n'
    files.set('/s/Home/Books.base', `${BOOKS}${shelf}orden:\n  template: "[[Templates/Book]]"\n`)
    await add({})
    await add({ view: 'Shelf' })
    vi.useRealTimers()
    expect(files.get('/s/Home/Books/Emma.md')).toBe('---\nstatus: new\n---\nAdded 2026-10-08 at 05:00\n')
    expect(files.get('/s/Home/Books/Emma 2.md')).toBe('# Emma 2 on the shelf\n')
  })
  test('shows no protected note as a row, fills none from one, and makes none in a protected folder', async () => {
    files.set('/s/Home/Shelf.base', `${BOOKS}orden:\n  template: '[[Books/Dune]]'\n`)
    files.set('/s/Home/Books/Dune.md', 'the secret words\n').set('/s/Home/Books/Emma.md', 'open words\n')
    lock('/s/Home/Books/Dune.md')
    const query = () => resultOf('query_base', { space: 'Home', path: 'Books.base' })
    expect(await query()).toMatchObject({ total: 1, groups: [{ rows: [{ path: 'Books/Emma.md' }] }] })
    const was = held()
    expect(await add({ base: 'Shelf.base' })).toMatchObject({ code: 'protected' })
    lock('/s/Home/Books')
    expect(await add({})).toMatchObject({ code: 'protected' })
    expect(await query()).toMatchObject({ total: 0 })
    expect(held()).toEqual(was)
  })
  test('a canvas and the bookmarks keep every edit asked at once, and a canvas the version before', async () => {
    const names = ['One', 'Two', 'Three']
    await Promise.all([
      ...names.map((name) => call('edit_base', { path: 'Books.base', ops: [{ op: 'add_view', name, type: 'cards' }] })),
      ...names.map((text) => call('edit_canvas', { path: 'board.canvas', ops: [{ op: 'add_card', text }] })),
      ...['Soup.md', 'Plan.md'].map((path) => call('bookmarks', { op: 'add', path })),
    ])
    for (const name of names) {
      expect(files.get('/s/Work/Books.base')).toContain(`name: ${name}`)
      expect(files.get('/s/Work/board.canvas')).toContain(name)
    }
    expect(marks['/s/Work']?.map((one) => one.path).sort()).toEqual(['Plan.md', 'Soup.md'])
    const kept = asked.find((one) => one.command === 'snapshot_note')?.args
    expect(kept).toEqual({ path: '/s/Work/board.canvas', content: BLANK })
  })
  test('rows are changed until the reader presses the stop', async () => {
    const change = { space: 'Home', paths: ['Soup.md', 'Recipes'], properties: { done: true } }
    expect(await resultOf('edit_rows', change)).toEqual({ changed: ['Soup.md', 'Recipes.md'] })
    expect(files.get('/s/Home/Soup.md')).toBe('---\ndone: true\n---\n# Soup\n\n- [ ] Buy milk\n')
    docs.changeNote.mockClear()
    docs.changeNote.mockImplementationOnce(async (_agent, at) => {
      tellAgents({ kind: 'paused', agent: 'claude-code' })
      return { path: at.path, edits: 1, lines: [] }
    })
    expect(await call('edit_rows', change)).toMatchObject({
      code: 'stopped',
      message: expect.stringContaining('changed Soup.md') as string,
    })
    expect(docs.changeNote).toHaveBeenCalledTimes(1)
  })
})
describe('a picture an agent puts into a note', () => {
  const KEPT = 'https://orden\\.so/i/[0-9a-f]{64}\\.png'
  const inSpace = (path: string, bytes = PNG) => {
    files.set(path, '')
    pictures.bytes.set(path, bytes)
  }
  test('ends as the stored picture’s address, from wherever it was linked, and the note draws it from those bytes', async () => {
    inSpace('/s/Work/assets/plot.png')
    pictures.work.set('assets/fig.png', PNG)
    for (const [linked, written] of [
      ['![Plot](assets/fig.png)', `!\\[Plot\\]\\(${KEPT}\\)`],
      ['![](../Work/assets/plot.png)', `!\\[\\]\\(${KEPT}\\)`],
      ['![[plot.png]]', KEPT],
      ['<img src="assets/fig.png" alt="Chart">', `<img src="${KEPT}" alt="Chart">`],
      [`![x](data:image/png;base64,${base64(PNG)})`, `!\\[x\\]\\(${KEPT}\\)`],
    ] as const) {
      files.delete('/s/Work/New.md')
      const edits = [{ at: { end: true }, insert_after: linked }]
      expect([linked, await code('edit_note', { path: 'Plan', edits })]).toEqual([linked, 'ok'])
      expect([linked, await code('write_note', { path: 'New', content: `${linked}\n` })]).toEqual([linked, 'ok'])
      const sent = (docs.editNote.mock.lastCall?.[2] as { insert_after: string }[])[0]?.insert_after ?? ''
      for (const words of [sent, files.get('/s/Work/New.md') ?? '']) {
        expect(words).toMatch(new RegExp(written))
        expect(words).not.toMatch(/plot\.png|fig\.png|data:/)
      }
    }
    expect(files.has('/s/Work/assets/plot.png')).toBe(true)
    expect(pictures.kept.at(-1)).toMatchObject({ type: 'image/png', note: '/s/Work/New.md' })
    const { pictureBytes } = await import('../src/lib/platform/src/api')
    const drawn = await pictureBytes(pictures.kept[0]?.address ?? '')
    expect(new Uint8Array((await drawn?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(PNG)
    const again = pictures.kept.at(-1)?.address ?? ''
    expect(await code('write_note', { path: 'Copy', content: `![](${again})\n` })).toBe('ok')
    expect(pictures.kept.at(-1)).toMatchObject({ note: '/s/Work/Copy.md', address: again })
  })
  test('refuses the write when it is nowhere, no picture, a link into another space, or nobody is signed in', async () => {
    const nowhere = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }))
    inSpace('/s/Work/assets/plot.png')
    inSpace('/s/Work/assets/leak.png')
    inSpace('/s/Home/private.png')
    realOf.set('/s/Work/assets/leak.png', '/s/Home/private.png')
    pictures.work.set('notes.png', new TextEncoder().encode('just words'))
    const was = held()
    for (const [target, wanted, message, signedIn] of [
      ['assets/nowhere.png', 'not_found', /assets\/nowhere\.png.*working folder/, true],
      [`https://orden.so/i/${'9'.repeat(64)}.png`, 'not_found', /not in Orden/, true],
      ['assets/leak.png', 'not_found', /leak\.png/, true],
      ['notes.png', 'bad_arguments', /./, true],
      ['assets/plot.png', 'failed', /signed in/, false],
    ] as const) {
      pictures.signedIn = signedIn
      const words = `![](${target})`
      for (const [verb, args] of [
        ['write_note', { path: 'New', content: words }],
        ['edit_note', { path: 'Plan', edits: [{ at: { end: true }, insert_after: words }] }],
      ] as const) {
        expect(await call(verb, args), target).toMatchObject({
          code: wanted,
          message: expect.stringMatching(message) as string,
        })
      }
    }
    nowhere.mockRestore()
    expect(held()).toEqual(was)
  })
  test('already in the note is left as it is, and one still to upload is said to wait', async () => {
    files.set('/s/Work/Plan.md', '![](assets/old.png)\n')
    expect(await code('write_note', { path: 'Plan', content: '![](assets/old.png)\n\nMore.\n' })).toBe('ok')
    expect(pictures.kept).toEqual([])
    pictures.uploaded = false
    pictures.work.set('plot.png', PNG)
    const waiting = { pictures_waiting: [expect.stringMatching(KEPT)] }
    expect(await resultOf('write_note', { path: 'Waiting', content: '![](plot.png)\n' })).toMatchObject(waiting)
  })
  describe('by add_picture', () => {
    const OUTSIDE = '/home/me/shots/plot.png'
    const ADDRESS = 'https://pictures.example/a/plot.png?x=1'
    const wide = (change = {}) => agent({ scopes: [...EVERY, 'files', 'network', 'clipboard'], ...change })
    const add = (args: Args, caller?: Caller) => call('add_picture', { path: 'Plan', ...args }, caller)
    const asksCrate = () => asked.filter((one) => one.command === 'agents_picture').map((one) => one.args)
    const holds = (bytes: Uint8Array | null, type = 'image/png') => {
      const item = { types: [type], getType: () => Promise.resolve(new Blob([(bytes ?? PNG).slice()], { type })) }
      const read = vi.fn(() => (bytes ? Promise.resolve([item]) : Promise.reject(new Error('no'))))
      vi.stubGlobal('navigator', { userAgent: '', clipboard: { read } })
      return read
    }
    test('is one source, put with its words and size where at says', async () => {
      pictures.work.set('plots/fig.png', PNG)
      const sized = { path: 'Fresh', data: base64(PNG), alt: 'The plot', width: 320 }
      expect(await add(sized)).toMatchObject({ result: { picture: expect.stringMatching(KEPT) as string } })
      expect(files.get('/s/Work/Fresh.md')).toMatch(new RegExp(`!\\[The plot\\|320\\]\\(${KEPT}\\)`))
      await add({ file: 'plots/fig.png', at: { heading: 'Plan' } })
      const insert_after = expect.stringMatching(new RegExp(`^!\\[\\]\\(${KEPT}`)) as string
      expect(docs.editNote.mock.lastCall?.[2]).toEqual([{ at: { heading: 'Plan' }, insert_after }])
      const was = held()
      for (const [args, wanted] of [
        [{}, 'bad_arguments'],
        [{ data: base64(PNG), file: 'fig.png' }, 'bad_arguments'],
        [{ data: base64(PNG), width: 0 }, 'bad_arguments'],
        [{ data: btoa('words') }, 'bad_arguments'],
        [{ file: 'missing.png' }, 'not_found'],
      ] as const) {
        expect(await add(args), JSON.stringify(args)).toMatchObject({ code: wanted })
      }
      pictures.signedIn = false
      expect(await add({ data: base64(PNG) })).toMatchObject({ code: 'failed' })
      expect(held()).toEqual(was)
    })
    test('from outside needs the scope of its source, and nothing is read or asked without it', async () => {
      inSpace('/s/Work/assets/plot.png', new Uint8Array([...PNG, 9]))
      pictures.work.set('~/plot.png', PNG)
      const read = holds(PNG)
      for (const args of [{ file: OUTSIDE }, { file: '~/plot.png' }, { url: ADDRESS }, { clipboard: true }]) {
        expect(await add(args), JSON.stringify(args)).toMatchObject({ code: 'not_granted' })
      }
      expect([asks(), asksCrate(), pictures.kept, read.mock.calls]).toEqual([[], [], [], []])
      pictures.work.set('/home/me/.local/share/orden/ai/plot.png', PNG)
      expect(await add({ file: '/home/me/.local/share/orden/ai/plot.png' })).toMatchObject({ status: 'ok' })
      expect(asksCrate()).toEqual([])
    })
    test('from a file or an address is read by the crate, whose question or refusal is the answer, and only then the note is asked about', async () => {
      inSpace('/s/Work/assets/plot.png', new Uint8Array([...PNG, 9]))
      const { sha256 } = await import('../src/lib/platform/src/api')
      const answers = fetched
      for (const from of [{ file: OUTSIDE }, { url: ADDRESS }]) {
        asked.length = 0
        const confirmed = () => add(from, wide({ mode: 'confirm' }))
        fetched = NEEDS
        expect(await confirmed()).toMatchObject(NEEDS)
        for (const [said, wanted] of [
          [{ status: 'error', code: 'denied', message: 'no' }, 'denied'],
          [{ status: 'ok', result: { status: 404, body: base64(PNG), base64: true } }, 'failed'],
          [{ status: 'ok', result: { body: base64(PNG), base64: true, truncated: true } }, 'bad_arguments'],
          [{ status: 'ok', result: { body: '<html>', base64: false } }, 'bad_arguments'],
        ] as const) {
          fetched = said
          expect(await confirmed()).toMatchObject({ code: wanted })
        }
        expect([asks(), pictures.kept]).toEqual([[], []])
        fetched = answers
        expect(await confirmed()).toMatchObject({ status: 'ok' })
        expect(asksCrate().at(-1)).toEqual({ by: { call: { run: 1, of: 'this call' } }, from })
        expect(asks()).toMatchObject([{ category: 'writing' }])
        expect(pictures.kept.splice(0)).toMatchObject([
          { name: 'plot.png', address: expect.stringContaining(await sha256(PNG.slice().buffer)) as string },
        ])
      }
    })
    test('from the clipboard is read once the reader said yes, and must be a picture', async () => {
      const read = holds(PNG)
      const confirms = wide({ mode: 'confirm' })
      answer = NEEDS
      await add({ clipboard: true }, confirms)
      expect(read).not.toHaveBeenCalled()
      answer = OK
      expect(await add({ clipboard: true }, confirms)).toMatchObject({ status: 'ok' })
      holds(PNG, 'text/plain')
      expect(await add({ clipboard: true }, wide())).toMatchObject({ code: 'not_found' })
      holds(null)
      expect(await add({ clipboard: true }, wide())).toMatchObject({ code: 'failed' })
      expect(pictures.kept).toHaveLength(1)
    })
    test('on a canvas is a card where at says or in free space; none on a page that is not there, or once the call is over', async () => {
      const to = { path: 'board.canvas', data: base64(PNG) }
      const was = held()
      expect(await add({ ...to, at: { page: 3 } })).toMatchObject({ code: 'bad_arguments' })
      expect(await add({ ...to, path: 'gone.canvas' })).toMatchObject({ status: 'error' })
      expect(held()).toEqual(was)
      const late = await runAgentVerb('add_picture', { space: 'Work', ...to }, agent(), AbortSignal.abort())
      expect(late).toMatchObject({ code: 'timeout' })
      expect(files.get('/s/Work/board.canvas')).toBe(BLANK)
      const placed = { x: 40, y: 60, width: 300, height: 100 }
      await add({ ...to, at: { x: 40, y: 60 }, width: 300, height: 100 })
      await add(to)
      const { nodes } = JSON.parse(files.get('/s/Work/board.canvas') ?? '{}') as { nodes: Record<string, number>[] }
      expect(nodes[0]).toMatchObject({ type: 'file', file: expect.stringMatching(KEPT) as string, ...placed })
      expect(nodes[1]?.y).toBeGreaterThanOrEqual(160)
    })
  })
})

import { tokenOf, withLook } from './look'
import {
  agentVerbNames,
  type AgentHeard,
  providePort,
  type Reach,
  runAgentVerb,
  type WebLent,
  webPages,
} from '@orden/contracts'
import { bodyFor } from '@orden/markdown/note-name'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { answerThreadSpaces, callerOf, type Caller, READER } from '../src/lib/automation/src/api'
import { AGENT_WINDOW_VERBS } from '../src/lib/agent-protocol/src/api'
import { type FileOp, FileOps, keeping, type Kind } from '../src/lib/file-ops/src/api'
import { freshAnswer, memoryStorage } from './disk'
import { TOOL_TABLE } from './tool-table'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
const work = { id: 'work', name: 'Work', root: '/s/Work' }
const home = { id: 'home', name: 'Home', root: '/s/Home' }
const secret = { id: 'secret', name: 'Secret', root: '/s/Secret' }
const files = new Map<string, string>()
const folders = new Set<string>()
const unreadable = new Set<string>()
const appearing = new Map<string, string>()
interface Entry {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Entry[]
}
function treeOf(root: string): Entry {
  const top: Entry = { name: root, path: root, is_dir: true, modified: 0, created: 0, children: [] }
  const at = new Map<string, Entry>([[root, top]])
  const under = (path: string, is_dir: boolean) => {
    const parent = path.slice(0, path.lastIndexOf('/'))
    if (!at.has(parent)) under(parent, true)
    const entry: Entry = {
      name: path.slice(path.lastIndexOf('/') + 1),
      path,
      is_dir,
      modified: 1,
      created: 1,
      children: [],
    }
    at.get(parent)?.children.push(entry)
    at.set(path, entry)
  }
  for (const path of [...folders].sort()) if (path.startsWith(`${root}/`)) under(path, true)
  for (const path of [...files.keys()].sort()) if (path.startsWith(`${root}/`)) under(path, false)
  return top
}
const tabs = [
  {
    id: 't1',
    kind: 'note',
    path: '/s/Work/Plan.md',
    paneId: 'p1',
    shown: 'Plan',
    note: { live: { readerAt: null }, shared: null },
  },
  {
    id: 't2',
    kind: 'note',
    path: '/s/Work/Pinned.md',
    paneId: 'p1',
    shown: 'Pinned',
    note: { live: { readerAt: null }, shared: null },
  },
  {
    id: 'w1',
    kind: 'web',
    path: '/s/Work/Docs.url',
    paneId: 'p2',
    shown: 'Docs',
    note: { live: { readerAt: null }, shared: null },
  },
]
const marks: Record<string, { kind: string; path: string; text: string }[]> = {}
const workspace = {
  spaces: [work, home, secret],
  get notes() {
    return [...files.keys()]
      .filter((path) => path.endsWith('.md'))
      .map((path) => ({ path, name: path.split('/').pop() ?? path }))
  },
  rootHolding: (path: string) => [work, home, secret].find((one) => path.startsWith(`${one.root}/`))?.root ?? null,
  itemMeta: { of: () => null, set: () => undefined },
  get shownSpaces() {
    return this.spaces
  },
  activeSpaceId: 'work',
  get activeSpace() {
    return this.spaces.find((one) => one.id === this.activeSpaceId) ?? null
  },
  get wholeTree() {
    return treeOf(this.activeSpace?.root ?? '')
  },
  tabs,
  panes: { focusedId: 'p1', at: (id: string) => (id === 'p3' ? null : { id }) },
  spaceOf: (note: { home?: string }) => note.home ?? 'work',
  activeTabId: 't1',
  previewTabId: null,
  outside: (path: string) => !['/s/Work/', '/s/Home/', '/s/Secret/'].some((root) => path.startsWith(root)),
  get active() {
    return tabs[0]
  },
  showSpace: vi.fn(),
  selectSpace: vi.fn(),
  noteText: (path: string) => Promise.resolve(files.get(path) ?? null),
  keepsArchived: (path: string) => path === '/s/Home/Old.md',
  remove: vi.fn((path: string) => {
    files.delete(path)
    return Promise.resolve()
  }),
  rename: vi.fn(() => Promise.resolve()),
  moveMany: vi.fn(() => Promise.resolve()),
  loadTree: vi.fn(() => Promise.resolve()),
  openEntry: vi.fn(() => Promise.resolve()),
  openPage: vi.fn(() => 't1'),
  close: vi.fn(),
  activate: vi.fn(),
  split: vi.fn(),
  showing: (pane: string) => tabs.find((one) => one.paneId === pane) ?? null,
  webAddressOf: () => 'https://docs.example/',
  archive: {
    keysOf: (root: string) => new Set(root === '/s/Home' ? ['Old.md'] : []),
  },
  leftOutOf: (root: string) => (root === '/s/Home' ? ['Old.md'] : []),
  bookmarks: {
    of: (root: string) => marks[root] ?? [],
    put: vi.fn((root: string, list: { kind: string; path: string; text: string }[]) => {
      marks[root] = list
    }),
    remove: vi.fn(),
  },
  documentAt: () => null,
  fileOps: new FileOps(),
  holdingUnder: vi.fn((_path: string, run: () => Promise<void>) => run()),
  undone: { moved: () => undefined },
  renameOnDisk: vi.fn(async (from: string, to: string) => {
    const { invoke } = await import('../src/lib/platform/src/tauri')
    await invoke('rename_note', { from, to })
  }),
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
const asked: { command: string; args: Record<string, unknown> }[] = []
let answer: Record<string, unknown> = { status: 'ok', result: {} }
let beforeAnswer = (): void => undefined
const PAGE = {
  url: 'https://docs.example/a',
  title: 'A page',
  html: '<article><p>Words of the page.</p></article>',
}
let captured: Record<string, unknown> = {}
let fetched: Record<string, unknown> = {}
function reads(result: Record<string, unknown>) {
  captured = { status: 'ok', result: { ...PAGE, ...result }, untrusted: PAGE.url }
}
const shell = {
  hangs: false,
  output: null as { onmessage: (message: unknown) => void } | null,
}
const realOf = new Map<string, string>()
const overOther = (held: string | undefined, was: unknown) =>
  was !== undefined && was !== 'none' && (was as { token?: string }).token !== tokenOf(held ?? '')
const unsure = new Set<string>()
function crate(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  asked.push({ command, args })
  const path = typeof args.path === 'string' ? args.path : ''
  switch (command) {
    case 'held_at': {
      const real = realOf.get(path) ?? path
      if (![files, folders, unreadable, pictures.bytes].some((one) => one.has(real))) return Promise.resolve(null)
      const rootOf = (one: string) => /^\/s\/[^/.]+(?=\/)/.exec(one)?.[0] ?? null
      return Promise.resolve({ root: rootOf(real), written: rootOf(path), path: real })
    }
    case 'read_tree':
      return Promise.resolve(treeOf(String(args.root)))
    case 'read_note': {
      const real = realOf.get(path) ?? path
      if (unreadable.has(real)) return Promise.reject(new Error('stream did not contain valid UTF-8'))
      return files.has(real) ? Promise.resolve(files.get(real)) : Promise.reject(new Error('gone'))
    }
    case 'file_there':
      if (unsure.has(path)) return Promise.reject(new Error('the disk did not answer'))
      return Promise.resolve(
        realOf.has(path) || [files, folders, unreadable, pictures.bytes].some((one) => one.has(path)),
      )
    case 'path_exists': {
      const came = appearing.get(path)
      if (came !== undefined) {
        appearing.delete(path)
        files.set(path, came)
      }
      const real = realOf.get(path) ?? path
      return Promise.resolve(files.has(real) || unreadable.has(real) || folders.has(real))
    }
    case 'write_note':
      if (typeof args.fresh === 'string' && realOf.has(path)) return Promise.resolve(null)
      if (overOther(files.get(realOf.get(path) ?? path), args.was)) return Promise.resolve('changed')
      realOf.delete(path)
      files.set(path, String(args.content))
      return Promise.resolve(freshAnswer(args))
    case 'rename_note': {
      const from = String(args.from)
      const to = String(args.to)
      files.set(to, files.get(from) ?? '')
      files.delete(from)
      return Promise.resolve()
    }
    case 'create_folder':
      folders.add(path)
      return Promise.resolve()
    case 'agents_ask':
      beforeAnswer()
      return Promise.resolve(answer)
    case 'agents_dialog_path':
      return Promise.resolve(answer)
    case 'agents_capture':
      return Promise.resolve(captured)
    case 'agents_picture':
      return Promise.resolve(fetched)
    case 'save_asset':
      return Promise.resolve(`files/${String(args.name)}`)
    case 'read_asset': {
      const bytes = pictures.bytes.get(path)
      if (!bytes) return Promise.reject(new Error('not there'))
      return Promise.resolve(`data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`)
    }
    case 'agent_work_picture': {
      const bytes = pictures.work.get(String(args.target))
      return bytes ? Promise.resolve(bytes.slice().buffer) : Promise.reject(new Error('not there'))
    }
    case 'agents_log':
      return Promise.resolve(log)
    case 'pty_spawn':
      shell.output = args.output as typeof shell.output
      return Promise.resolve()
    case 'pty_write':
      if (args.data === 'exit\r' && !shell.hangs) shell.output?.onmessage({ exit: 0 })
      return Promise.resolve()
    default:
      return Promise.resolve(null)
  }
}
vi.mock('../src/lib/platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../src/lib/platform/src/tauri')>()),
  invoke: withLook((command: string, args?: Record<string, unknown>) =>
    command === 'ai_tool_table' ? Promise.resolve(TOOL_TABLE) : crate(command, args),
  ),
}))
vi.mock('../src/lib/crate/src/native', async (original) => ({
  ...(await original<typeof import('../src/lib/crate/src/native')>()),
  Channel: class {
    onmessage: (message: unknown) => void = () => undefined
  },
}))
vi.mock('../src/lib/sharing/src/api', () => ({
  trustsHtmlAt: () => true,
  isShared: (root: string) => root === '/s/Home',
  reachedByOthers: (path: string | null) => path !== null && (path.startsWith('/s/Home/') || othersWrite.has(path)),
  reachedAs: (path: string | null) =>
    path === null ? null : path.startsWith('/s/Home/') ? 'space' : othersWrite.has(path) ? 'note' : null,
  reachedByOthersIn: (root: string) =>
    root === '/s/Home' || [...othersWrite].some((path) => path.startsWith(`${root}/`)),
  canWriteAt: (path: string) => ![...readOnly].some((root) => path.startsWith(`${root}/`)),
  roleOf: (root: string) => (readOnly.has(root) ? 'read' : 'owner'),
}))
const othersWrite = new Set<string>()
const readOnly = new Set<string>()
const indexed: { root: string; asked: string; args: unknown[] }[] = []
vi.mock('../src/lib/link-index/src/api', () => {
  class Links {
    root = ''
    archivedIn: (root: string) => ReadonlySet<string> = () => new Set()
    build(root: string) {
      this.root = root
      indexed.push({ root, asked: 'build', args: [] })
      return Promise.resolve()
    }
    scanned() {
      return Promise.resolve()
    }
    backlinks(path: string) {
      indexed.push({ root: this.root, asked: 'backlinks', args: [path] })
      const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '')
      return [...files]
        .filter(([at, text]) => at.startsWith(`${this.root}/`) && text.includes(`[[${name}]]`))
        .map(([at]) => ({
          path: at.slice(this.root.length + 1),
          name: '',
          line: 2,
          text: ` [[${name}]] `,
        }))
    }
    outgoing() {
      return []
    }
    fileFor() {
      return null
    }
    retarget(...args: unknown[]) {
      indexed.push({ root: this.root, asked: 'retarget', args })
      return Promise.resolve(1)
    }
    notesMoved(...args: unknown[]) {
      indexed.push({ root: this.root, asked: 'notesMoved', args })
    }
    noteGone(...args: unknown[]) {
      indexed.push({ root: this.root, asked: 'noteGone', args })
    }
    follow(op: FileOp) {
      if (op.op === 'moved') this.notesMoved(op.from, op.to)
      else if (op.op === 'removed') this.noteGone(op.path)
    }
    noteSaved() {
      return undefined
    }
  }
  const links = new Links()
  links.root = '/s/Work'
  return { links, spaceLinks: () => new Links() }
})
vi.mock('@orden/scan/search/query', () => ({ parseQuery: (text: string) => ({ text }) }))
const searched: string[] = []
vi.mock('../src/lib/search/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/search/src/api')>()),
  searchSpace: (
    root: string,
    query: { text: string },
    _terms: unknown,
    _limit: number,
    found: (batch: { hits: unknown[] }) => void,
    excluded: string[],
  ) => {
    searched.push(root)
    const hits = [...files]
      .filter(([at]) => at.startsWith(`${root}/`) && !excluded.some((one) => at.endsWith(one)))
      .filter(([, text]) => text.toLowerCase().includes(query.text.toLowerCase()))
      .map(([at, text]) => ({
        path: at,
        name: '',
        line: 0,
        text: text.split('\n')[0] ?? '',
        ranges: [],
      }))
    found({ hits })
    return Promise.resolve()
  },
}))
const docs = {
  readNote: vi.fn((at: { path: string; space: string }) => {
    const root = [work, home, secret].find((one) => one.id === at.space)?.root ?? ''
    return Promise.resolve({
      path: at.path,
      space: at.space,
      rev: 'r1',
      open: false,
      typing: false,
      text: files.get(`${root}/${at.path}`) ?? '',
      tasks: [{ anchor: { task: 'Buy milk' }, done: false, line: 2 }],
    })
  }),
  editNote: vi.fn(
    (
      _agent: unknown,
      at: { path: string },
      _edits?: unknown,
      _ifRev?: string,
      _deadline?: AbortSignal,
    ): Promise<unknown> => Promise.resolve({ path: at.path, rev: 'r2', edits: 1, lines: [0] }),
  ),
  writeNote: vi.fn((_agent: unknown, at: { path: string }, _text?: string) =>
    Promise.resolve({ path: at.path, rev: 'r2', edits: 1, lines: [0] }),
  ),
}
const heard: ((event: AgentHeard) => void)[] = []
vi.mock('../src/lib/agent-docs/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/agent-docs/src/api')>()),
  agentDocs: () => Promise.resolve({ notes: docs }),
}))
providePort('agents.reader', {
  knows: () => Promise.resolve(false),
  waiting: () => Promise.resolve(0),
  ask: () => Promise.resolve(''),
  answer: () => undefined,
  heard: () => Promise.resolve(null),
  asked: () => Promise.resolve(() => undefined),
  gone: () => Promise.resolve(),
  hear: (on) => {
    heard.push(on)
    return Promise.resolve(() => undefined)
  },
})
const pngOut = vi.hoisted(() => {
  let over = (): void => undefined
  const held = new Promise<void>((resolve) => (over = resolve))
  return { held, over: () => over() }
})
const shownDialogs = vi.hoisted(() => [] as string[])
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: () => {
    shownDialogs.push('save')
    return Promise.resolve('/reader/Plan.md')
  },
}))
vi.mock('../src/lib/commands/src/api', () => ({
  appCommands: () => [
    { id: 'files', label: 'File list', run: () => ran.push('files') },
    { id: 'record', label: 'Record', byHand: true, run: () => ran.push('record') },
    { id: 'new-terminal', label: 'New terminal', ownWindow: true, run: () => ran.push('shell') },
    { id: 'close-window', label: 'Close window', run: () => ran.push('close-window') },
    { id: 'share', label: 'Share this space', run: () => ran.push('share') },
    { id: 'space:home', label: 'Space: Home', run: () => ran.push('space:home') },
    { id: 'close-all', label: 'Close all', run: () => ran.push('close-all') },
    { id: 'settings', label: 'Settings', run: () => ran.push('settings') },
    { id: 'graph', label: 'Graph', run: () => ran.push('graph') },
    { id: 'reformat', label: 'Tidy up', run: () => ran.push('reformat') },
    { id: 'edit.delete-line', label: 'Delete the line', run: () => ran.push('delete-line') },
    { id: 'undo-file', label: 'Undo', run: () => ran.push('undo-file') },
    { id: 'theme:night', label: 'Theme: Night', run: () => ran.push('theme') },
    { id: 'row-from-next-year', label: 'Something new', run: () => ran.push('new') },
    { id: 'new-unique', label: 'New note', run: () => ran.push('new-unique') },
    { id: 'new-canvas', label: 'New canvas', run: () => ran.push('new-canvas') },
    { id: 'new-database', label: 'New base', run: () => ran.push('new-database') },
    { id: 'copy-uri', label: 'Copy link', run: () => ran.push('copy') },
    { id: 'import', label: 'Import files', run: () => ran.push('import') },
    { id: 'export-docx', label: 'Export as Word', disabled: true, run: () => ran.push('export-docx') },
    {
      id: 'export-pdf',
      label: 'Export as PDF',
      run: async (answer?: (write: boolean) => Promise<string | null>, reach?: Reach) => {
        pictured.push(reach)
        ran.push(`export-pdf:${(await answer?.(true)) ?? 'cancelled'}`)
      },
    },
    {
      id: 'export-html',
      label: 'Export as HTML',
      run: () =>
        import('../src/lib/ui-kit/src/api').then(({ busy }) =>
          busy.doing('Exporting', () => Promise.reject(new Error('the page would not render')), 'export-html'),
        ),
    },
    {
      id: 'export-png',
      label: 'Export as PNG',
      run: () => {
        ran.push('export-png')
        return pngOut.held
      },
    },
  ],
}))
const ran: string[] = []
const pictured: (Reach | undefined)[] = []
providePort('export.notePicture', {
  png: (_note, _width, _look, reach) => {
    pictured.push(reach)
    return Promise.resolve(null)
  },
})
const rows = {
  numbers: false,
  accent: 'violet',
  languages: new Set(['en']),
}
vi.mock('../src/lib/settings/src/declarations', () => ({
  declarations: () =>
    Promise.resolve([
      {
        kind: 'switch',
        key: 'editor.numberHeadings',
        label: 'Number headings',
        hint: 'Numbers every heading.',
        get: () => rows.numbers,
        set: (on: boolean) => (rows.numbers = on),
      },
      {
        kind: 'swatches',
        key: 'appearance.accent',
        label: 'Accent',
        hint: 'The colour of buttons, links and the selection.',
        options: [{ value: 'violet' }, { value: 'blue' }],
        get: () => rows.accent,
        set: (value: string) => (rows.accent = value),
      },
      ...['en', 'de'].map((member) => ({
        kind: 'switch',
        key: 'spelling.languages',
        member,
        label: member,
        hint: 'The languages spelling is checked in.',
        get: () => rows.languages.has(member),
        set: (on: boolean) => (on ? rows.languages.add(member) : rows.languages.delete(member)),
      })),
    ]),
}))
const lending = {
  adopt: () => Promise.resolve(),
  lend: vi.fn((_tab: string, _as: WebLent) => Promise.resolve()),
  unlend: vi.fn(),
  readerStore: () => Promise.resolve(null),
}
providePort('web.lending', lending)
const { webNotes } = await import('../src/lib/web-tab/src/api')
providePort('web.pages', {
  ...webPages(),
  addressOf: () => 'https://docs.example/a',
  clip: () =>
    Promise.resolve({
      url: 'https://docs.example/a',
      title: 'A page',
      html: '<article><p>Words of the page.</p></article>',
    }),
  articleOf: async (page) => (await (await webNotes()).articleOf(page)).html,
  clipNote: async (page, on) => (await webNotes()).clipNote(page, on),
})
vi.mock('../src/lib/history/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/history/src/api')>()),
  versionsOf: () => Promise.resolve([{ at: 1_000, size: 9, path: '/h/1', by: '' }]),
  versionText: () => Promise.resolve('old words'),
}))
vi.mock('../src/lib/sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
const openDocument = vi.hoisted(() => vi.fn((_path: string) => Promise.reject(new Error('no PDF here'))))
const papersRead = vi.hoisted(() => [] as string[])
vi.mock('../src/lib/pdf/src/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/lib/pdf/src/api')>()
  return {
    ...real,
    openDocument,
    paperBytesOf: async (...[at, reach]: Parameters<typeof real.paperBytesOf>) => {
      if (await real.paperInReach(at, reach)) papersRead.push(at.file)
      return null
    },
  }
})
vi.mock('../src/lib/terminal/src/shells.svelte', () => ({
  shells: { ask: () => Promise.resolve([]), chosen: { id: 'pwsh', name: 'PowerShell' } },
}))
vi.mock('../src/lib/tasks-model/src/api', async (actual) => {
  const real = await actual<typeof import('../src/lib/tasks-model/src/api')>()
  const disks = new Map<string, InstanceType<typeof real.MemoryTodoDisk>>()
  const store = new real.TodoStore({
    openDisk: (owner) => {
      const held = disks.get(owner ?? '') ?? new real.MemoryTodoDisk()
      disks.set(owner ?? '', held)
      return Promise.resolve(held)
    },
    now: () => Date.now(),
    channel: () => null,
    warn: () => undefined,
    later: () => () => undefined,
  })
  await store.opened({ owner: null, server: null, device: 'test' })
  return { ...real, todos: store }
})
vi.mock('../src/lib/rows/src/rows.svelte', async () => {
  const { noteRowsOf } = await import('@orden/scan/rows')
  const spaces = [work, home, secret]
  return {
    rows: {
      get shown() {
        return this.of
      },
      ready: true,
      of: (name: string) => {
        const space = spaces.find((one) => one.name === name)
        if (!space) return []
        return [...files]
          .filter(([at]) => at.startsWith(`${space.root}/`) && at.endsWith('.md'))
          .flatMap(([at, text]) => noteRowsOf(space.name, at.slice(space.root.length + 1), text))
          .filter((row) => row.kind !== 'task')
      },
    },
  }
})
let log: unknown[] = []
await import('./agent-verbs-wired')
const { answerTheCrate, writing } = await import('../src/lib/agent-host/src/api')
const { forgetIndexes } = await import('../src/lib/agent-host/src/links')
const { EXPERIMENTAL_WORD, BASES_WORD, hiddenKinds } = await import('../src/lib/gates/src/api')
const { theme } = await import('../src/lib/theme/src/api')
const EVERY = [
  'context',
  'notes.read',
  'notes.write',
  'tree',
  'workspace',
  'workspace.focus',
  'browser',
  'browser.reader',
  'settings',
  'terminal',
]
function agent(change: Record<string, unknown> = {}): Caller {
  return callerOf({
    id: 'claude-code',
    name: 'Claude Code',
    scopes: EVERY,
    spaces: ['Work', 'Home'],
    mode: 'unsupervised',
    programs: ['git'],
    ...change,
  })
}
function call(verb: string, args: Record<string, unknown>, caller: Caller = agent()) {
  return runAgentVerb(verb, args, caller)
}
beforeEach(() => {
  files.clear()
  folders.clear()
  unreadable.clear()
  appearing.clear()
  readOnly.clear()
  theme.scheme = 'system'
  Object.assign(rows, { numbers: false, accent: 'violet', languages: new Set(['en']) })
  files.set('/s/Work/Plan.md', '# Plan\n')
  files.set('/s/Work/Pinned.md', '# Pinned\n')
  files.set('/s/Home/Recipes.md', '# Recipes\n\nSee [[Soup]] tonight.\n')
  files.set('/s/Home/Soup.md', '# Soup\n\n- [ ] Buy milk\n')
  files.set('/s/Home/Old.md', '# Old soup\n')
  files.set('/s/Home/board.canvas', '{"nodes":[],"edges":[]}')
  files.set('/s/Secret/Diary.md', '# Diary\n')
  files.set('/s/Work/Docs.url', '[InternetShortcut]\nURL=https://docs.example/a\n')
  for (const key of Object.keys(marks)) Reflect.deleteProperty(marks, key)
  asked.length = 0
  indexed.length = 0
  searched.length = 0
  ran.length = 0
  answer = { status: 'ok', result: {} }
  shell.hangs = false
  reads({})
  forgetIndexes()
  hiddenKinds.hidden = [EXPERIMENTAL_WORD, BASES_WORD]
  pictures.bytes.clear()
  pictures.work.clear()
  pictures.kept.length = 0
  pictures.uploaded = true
  pictures.signedIn = true
  vi.clearAllMocks()
  for (const one of Object.values(docs)) one.mockReset()
})
describe('the verbs', () => {
  test('are the crate list, every one', async () => {
    expect((await agentVerbNames()).sort()).toEqual(Object.keys(AGENT_WINDOW_VERBS).sort())
  })
})
describe('what an approval asks the reader', () => {
  test('names notes, canvases and folders without the endings Orden keeps to itself, and keeps a PDF its own', async () => {
    files.set('/s/Home/Paper.pdf', '%PDF-1.7')
    answer = { status: 'needs_approval', approval: 'a1', summary: 'x' }
    const careful = agent({ mode: 'confirm' })
    const calls: [string, Record<string, unknown>][] = [
      ['edit_canvas', { space: 'Home', path: 'board.canvas', ops: [{ op: 'add_card', text: 'Hi' }] }],
      ['create_note', { space: 'Home', path: 'Stew', content: '# Stew\n' }],
      ['write_note', { space: 'Home', path: 'Soup', content: '# Soup!\n' }],
      ['append_note', { space: 'Home', path: 'Soup', content: 'More.' }],
      ['set_task', { space: 'Home', path: 'Soup', at: { task: 'Buy milk' }, done: true }],
      ['move_file', { space: 'Home', path: 'Soup.md', to: 'Food/Soup.md' }],
      ['trash_file', { space: 'Home', path: 'Recipes.md' }],
      ['trash_file', { space: 'Home', path: 'Paper.pdf' }],
    ]
    asked.length = 0
    for (const [verb, args] of calls) await call(verb, args, careful)
    const said = asked.filter((one) => one.command === 'agents_ask').map((one) => String(one.args.summary))
    expect(said).toHaveLength(calls.length)
    expect(said.filter((one) => /\.(md|canvas)\b/.test(one))).toEqual([])
    expect(said).toContain('Edit the canvas board in Home')
    expect(said).toContain('Move Soup to Food/Soup in Home')
    expect(said).toContain('Move Paper.pdf to Recently deleted')
  })
})
describe('another space, without switching', () => {
  test('an agent reads and writes Home while the reader stays in Work, tabs untouched', async () => {
    const before = JSON.stringify(tabs)
    const calls: [string, Record<string, unknown>][] = [
      ['list_notes', { space: 'Home' }],
      ['search_notes', { space: 'Home', query: 'soup' }],
      ['list_backlinks', { space: 'Home', path: 'Soup' }],
      ['read_note', { space: 'Home', path: 'Soup' }],
      ['read_canvas', { space: 'Home', path: 'board.canvas' }],
      ['edit_canvas', { space: 'Home', path: 'board.canvas', ops: [{ op: 'add_card', text: 'Hi' }] }],
      ['create_note', { space: 'Home', path: 'Stew', content: '# Stew\n' }],
      ['write_note', { space: 'Home', path: 'Soup', content: '# Soup!\n' }],
      ['append_note', { space: 'Home', path: 'Soup', content: 'More.' }],
      ['set_task', { space: 'Home', path: 'Soup', at: { task: 'Buy milk' }, done: true }],
      ['list_versions', { space: 'Home', path: 'Soup' }],
      ['bookmarks', { space: 'Home', op: 'add', path: 'Recipes.md' }],
      ['move_file', { space: 'Home', path: 'Soup.md', to: 'Food/Soup.md' }],
      ['create_folder', { space: 'Home', path: 'Drinks' }],
      ['trash_file', { space: 'Home', path: 'Recipes.md' }],
    ]
    for (const [verb, args] of calls) {
      expect(await call(verb, args), verb).toMatchObject({ ok: true, status: 'ok' })
    }
    expect(workspace.showSpace).not.toHaveBeenCalled()
    expect(workspace.selectSpace).not.toHaveBeenCalled()
    expect(workspace.activeSpace?.name).toBe('Work')
    expect(JSON.stringify(tabs)).toBe(before)
    expect(workspace.openEntry).not.toHaveBeenCalled()
    expect(workspace.close).not.toHaveBeenCalled()
    expect(workspace.activate).not.toHaveBeenCalled()
  })
  test('set_property with value null takes the property off, a value being something a note can be without', async () => {
    files.set('/s/Home/Soup.md', '---\nstatus: draft\n---\n# Soup\n')
    expect(await call('set_property', { space: 'Home', path: 'Soup', key: 'status', value: null })).toMatchObject({
      ok: true,
    })
    expect(docs.writeNote).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), '# Soup\n', 'r1', undefined)
  })
  test('set_task with done null is refused by name and changes nothing, done being whether to tick it', async () => {
    files.set('/s/Home/Soup.md', '# Soup\n\n- [x] Buy milk\n')
    expect(await call('set_task', { space: 'Home', path: 'Soup', at: { task: 'Buy milk' }, done: null })).toMatchObject(
      {
        code: 'bad_arguments',
      },
    )
    expect(files.get('/s/Home/Soup.md')).toBe('# Soup\n\n- [x] Buy milk\n')
  })
  test('a folder is listed as a folder, an empty one too, and a kind asked for leaves folders out', async () => {
    folders.add('/s/Home/Empty')
    folders.add('/s/Home/Old')
    files.set('/s/Home/Old/Stock.md', '# Stock\n')
    try {
      expect(await call('list_notes', { space: 'Home' })).toMatchObject({
        result: [
          { path: 'board.canvas', kind: 'canvas' },
          { path: 'Empty', kind: 'folder' },
          { path: 'Old', kind: 'folder' },
          { path: 'Old/Stock.md', kind: 'note' },
          { path: 'Recipes.md', kind: 'note' },
          { path: 'Soup.md', kind: 'note' },
        ],
      })
      const notes = (await call('list_notes', { space: 'Home', kind: 'note' })) as { result: { kind: string }[] }
      expect(notes.result.map((one) => one.kind)).toEqual(['note', 'note', 'note'])
      expect(await call('list_notes', { space: 'Home', kind: 'folder' })).toMatchObject({
        result: [
          { path: 'Empty', kind: 'folder' },
          { path: 'Old', kind: 'folder' },
        ],
      })
      expect(await call('list_notes', { space: 'Home', folder: 'Old' })).toMatchObject({
        result: [{ path: 'Old/Stock.md', kind: 'note' }],
      })
    } finally {
      folders.delete('/s/Home/Empty')
      folders.delete('/s/Home/Old')
      files.delete('/s/Home/Old/Stock.md')
    }
  })
  test('the tree of Home is read off the disk, and the search asked of Home', async () => {
    const listed = await call('list_notes', { space: 'Home' })
    expect(listed).toMatchObject({
      result: [
        { path: 'board.canvas', kind: 'canvas' },
        { path: 'Recipes.md', kind: 'note' },
        { path: 'Soup.md', kind: 'note' },
      ],
      untrusted: 'shared space Home',
    })
    expect(asked).toContainEqual({
      command: 'read_tree',
      args: { root: '/s/Home', options: { showHidden: false } },
    })
    const found = await call('search_notes', { space: 'Home', query: 'soup' })
    expect(searched).toEqual(['/s/Home'])
    expect(found).toMatchObject({
      result: [
        { space: 'Home', path: 'Recipes.md', line: 1 },
        { space: 'Home', path: 'Soup.md', line: 1 },
      ],
    })
  })
  test('a query or filter is at most 1000 characters, refused before any space is searched', async () => {
    const long = 'soup '.repeat(201)
    for (const [verb, args] of [
      ['search_notes', { query: long }],
      ['bookmarks', { space: 'Home', op: 'add', query: long }],
    ] as const) {
      expect(await call(verb, args)).toMatchObject({ code: 'bad_arguments' })
    }
    expect(searched).toEqual([])
    expect(marks['/s/Home']?.filter((one) => one.kind === 'search') ?? []).toEqual([])
  })
  test('the backlinks of Home come from an index of Home, not the window own', async () => {
    const answered = await call('list_backlinks', { space: 'Home', path: 'Soup' })
    expect(answered).toMatchObject({ result: [{ path: 'Recipes.md', line: 3 }] })
    expect(indexed).toContainEqual({ root: '/s/Home', asked: 'build', args: [] })
  })
  test('a move in Home rewrites the links through Home and tells its stores, off the reader undo', async () => {
    await call('move_file', { space: 'Home', path: 'Soup.md', to: 'Food/Soup' })
    expect(files.has('/s/Home/Food/Soup.md')).toBe(true)
    expect(workspace.holdingUnder).toHaveBeenCalledWith('/s/Home/Soup.md', expect.anything())
    expect(indexed).toContainEqual({
      root: '/s/Home',
      asked: 'retarget',
      args: ['/s/Home/Soup.md', '/s/Home/Food/Soup.md', '/s/Home', undefined, { moved: true }],
    })
    expect(workspace.fileMoved).toHaveBeenCalledWith('/s/Home/Soup.md', '/s/Home/Food/Soup.md', 'file')
    expect(indexed).toContainEqual({
      root: '/s/Home',
      asked: 'notesMoved',
      args: ['/s/Home/Soup.md', '/s/Home/Food/Soup.md'],
    })
    expect(workspace.rename).not.toHaveBeenCalled()
    expect(workspace.moveMany).not.toHaveBeenCalled()
  })
  test('the space that is open takes the tree own rename', async () => {
    expect(await call('move_file', { path: 'Plan.md', to: 'Old plan' })).toMatchObject({
      result: { from: 'Plan.md', to: 'Old plan.md', space: 'work' },
    })
    expect(workspace.rename).toHaveBeenCalledWith('/s/Work/Plan.md', 'Old plan.md')
  })
  test('a space the grant does not reach does not exist', async () => {
    const listed = await call('list_spaces', {})
    expect(listed).toMatchObject({ result: [{ name: 'Work', open: true }, { name: 'Home' }] })
    expect(JSON.stringify(listed)).not.toContain('Secret')
    const asked: Record<string, Record<string, unknown>> = {
      read_note: { path: 'Diary' },
      list_notes: {},
      search_notes: { query: 'x' },
      trash_file: { path: 'Diary' },
    }
    for (const [verb, args] of Object.entries(asked)) {
      expect(await call(verb, { space: 'Secret', ...args }), verb).toMatchObject({
        code: 'no_such_space',
        message: 'there is no space called Secret',
      })
    }
    await call('search_notes', { query: 'diary' })
    expect(searched).toEqual(['/s/Work', '/s/Home'])
  })
  test('the reader own command line reaches every space', async () => {
    expect(await call('list_notes', { space: 'Secret' }, READER)).toMatchObject({
      result: [{ path: 'Diary.md' }],
    })
  })
})
describe('the tree', () => {
  test('hides what is archived unless asked, and filters by kind and folder', async () => {
    expect(await call('list_notes', { space: 'Home', archived: true, kind: 'note' })).toMatchObject({
      result: [{ path: 'Old.md', archived: true }, { path: 'Recipes.md' }, { path: 'Soup.md' }],
    })
    expect(await call('list_notes', { space: 'Home', kind: 'sticker' })).toMatchObject({
      code: 'bad_arguments',
    })
  })
  test('never writes over a file, never puts a folder inside itself, and leaves hidden ones be', async () => {
    expect(await call('move_file', { space: 'Home', path: 'Soup.md', to: 'Recipes' })).toMatchObject({
      code: 'exists',
    })
    folders.add('/s/Home/Food')
    expect(await call('move_file', { space: 'Home', path: 'Food', to: 'Food/Inner' })).toMatchObject({
      code: 'bad_arguments',
    })
    expect(await call('trash_file', { space: 'Home', path: '.obsidian/app.json' })).toMatchObject({
      code: 'bad_arguments',
    })
    expect(await call('move_file', { space: 'Home', path: '../Work/Plan.md', to: 'x' })).toMatchObject({
      code: 'bad_arguments',
    })
  })
  test('trashes to Recently deleted with the agent named, never the archive, never a changed note', async () => {
    expect(await call('trash_file', { space: 'Home', path: 'Old.md' })).toMatchObject({
      code: 'archived',
    })
    expect(await call('trash_file', { space: 'Home', path: 'Soup', if_rev: 'stale' })).toMatchObject({
      code: 'rev_changed',
    })
    expect(await call('trash_file', { space: 'Home', path: 'Soup' })).toMatchObject({
      result: { path: 'Soup.md', trashed: true, space: 'home' },
    })
    expect(workspace.remove).toHaveBeenCalledWith('/s/Home/Soup.md', false)
  })
  test('trashes a file the reader has in front only when the reader asks', async () => {
    expect(await call('trash_file', { path: 'Plan.md' })).toMatchObject({ code: 'by_hand' })
    expect(workspace.remove).not.toHaveBeenCalled()
    expect(await call('trash_file', { path: 'Plan.md' }, READER)).toMatchObject({ status: 'ok' })
  })
  test('makes a folder once, and tells sync it came', async () => {
    workspace.fileCame.mockClear()
    expect(await call('create_folder', { path: 'Ideas' })).toMatchObject({ result: { made: true } })
    expect(await call('create_folder', { path: 'Ideas' })).toMatchObject({
      result: { made: false },
    })
    expect(workspace.loadTree).toHaveBeenCalled()
    expect(workspace.fileCame.mock.calls).toEqual([[expect.stringMatching(/\/Ideas$/), 'folder']])
  })
})
describe('the reader tabs', () => {
  test('opens behind the tab in front, and moves nothing the reader sees, whatever it was granted', async () => {
    const focused = agent({ scopes: [...EVERY, 'workspace.focus'], mode: 'autonomous' })
    await call('workspace_tabs', { op: 'open', path: 'Pinned.md' }, focused)
    expect(workspace.openEntry).toHaveBeenCalledWith('/s/Work/Pinned.md', {
      activate: false,
      beside: true,
    })
    for (const [args, why] of [
      [{ op: 'open', path: 'Soup.md', space: 'Home' }, 'opening a note in another space'],
      [{ op: 'focus', tab: 't2' }, 'bringing a tab to the front'],
      [{ op: 'split', tab: 't1' }, 'a split'],
      [{ op: 'close', tab: 't1' }, 'closing a tab the reader can see'],
    ] as const) {
      expect(await call('workspace_tabs', args, focused), why).toMatchObject({
        code: 'by_hand',
        message: expect.stringContaining(why) as string,
      })
    }
    expect(await call('workspace_tabs', { op: 'open', path: 'Soup.md', space: 'Home' }, focused)).toMatchObject({
      message: expect.stringContaining('orden://open?space=Home&path=Soup.md') as string,
    })
    expect(workspace.showSpace).not.toHaveBeenCalled()
    expect(workspace.activate).not.toHaveBeenCalled()
  })
  describe('of a space the grant does not reach', () => {
    const away = {
      id: 'x1',
      kind: 'web',
      path: null,
      paneId: 'p3',
      pinned: false,
      shown: 'Beta bank',
      note: { live: { readerAt: null }, shared: null, home: 'secret' },
    }
    const onlyWork = () => agent({ spaces: ['Work'] })
    beforeEach(() => {
      tabs.push(away as unknown as (typeof tabs)[number])
    })
    afterEach(() => {
      tabs.splice(tabs.indexOf(away as unknown as (typeof tabs)[number]), 1)
    })
    test('are not listed, in either list', async () => {
      const list = (await call('workspace_tabs', { op: 'list' }, onlyWork())) as {
        result: { id: string }[]
      }
      expect(list.result.map((one) => one.id)).toEqual(['t1', 't2', 'w1'])
      const context = (await call('get_context', {}, onlyWork())) as {
        result: { tabs: { id: string }[] }
      }
      expect(context.result.tabs.map((one) => one.id)).toEqual(['t1', 't2', 'w1'])
      const every = (await call('workspace_tabs', { op: 'list' }, agent({ spaces: 'all' }))) as {
        result: { id: string }[]
      }
      expect(every.result.map((one) => one.id)).toContain('x1')
    })
    test('are not told as the tab in front, nor its selection, when one is in front', async () => {
      const at = tabs.indexOf(away as unknown as (typeof tabs)[number])
      tabs.unshift(...tabs.splice(at, 1))
      try {
        expect(await call('get_context', {}, onlyWork())).toMatchObject({ result: { selected: null, selection: null } })
        expect(await call('get_context', {}, agent({ spaces: 'all' }))).toMatchObject({
          result: { selected: { id: 'x1' } },
        })
      } finally {
        tabs.push(...tabs.splice(0, 1))
      }
    })
    test('are not listed in the answer to a move the reader makes', async () => {
      const moved = vi.fn()
      Object.assign(workspace, { moveTab: moved })
      const answered = (await call('workspace_tabs', { op: 'move', tab: 't2', pane: 'p1' }, READER)) as {
        result?: { id: string }[]
      }
      expect(moved).toHaveBeenCalledWith('t2', 'p1', null)
      expect(answered.result?.map((one) => one.id)).toContain('t2')
    })
    test('do not exist by their id', async () => {
      for (const op of ['rename', 'focus', 'close', 'split', 'save']) {
        expect(await call('workspace_tabs', { op, tab: 'x1', name: 'n' }, onlyWork()), op).toMatchObject({
          code: 'no_such_tab',
        })
      }
      expect(workspace.close).not.toHaveBeenCalledWith('x1')
      for (const [verb, args] of [
        ['read_terminal', { tab: 'x1' }],
        ['type_terminal', { tab: 'x1', text: 'ls' }],
      ] as const) {
        expect(await call(verb, args, onlyWork()), verb).toMatchObject({
          code: 'no_such_tab',
        })
      }
    })
  })
  test('a site kept from the reader’s tabs stays out however it is written', async () => {
    const kept = agent({
      sites: { 'denied.example': 'deny', '*.star.example': 'deny', 'bank.example': 'agent-store' },
    })
    for (const url of [
      'https://denied.example/',
      'https://denied.example./',
      'https://a.denied.example../',
      'https://a.star.example/',
      'https://bank.example/',
      'https://www.bank.example./',
    ]) {
      expect(await call('workspace_tabs', { op: 'open', url }, kept), url).toMatchObject({
        code: 'site_denied',
      })
    }
    workspace.openPage.mockClear()
    const carved = agent({ sites: { 'evil.example': 'deny', 'ok.evil.example': 'allow' } })
    expect(await call('workspace_tabs', { op: 'open', url: 'https://ok.evil.example/' }, carved)).not.toMatchObject({
      code: 'site_denied',
    })
    expect(workspace.openPage).toHaveBeenCalled()
  })
  test('nothing an agent does moves the reader, whatever it may (#1070)', async () => {
    const everything = agent({ mode: 'autonomous' })
    vi.mocked(workspace.openEntry).mockClear()
    for (const [verb, args] of [
      ['workspace_tabs', { op: 'open', path: 'Pinned.md' }],
      ['create_note', { path: 'Fresh.md', content: '# Fresh', open: true }],
      ['write_note', { path: 'Plan.md', content: '# Plan\n' }],
      ['create_folder', { path: 'Later' }],
      ['move_file', { path: 'Fresh.md', to: 'Later/Fresh.md' }],
      ['read_note', { path: 'Plan.md' }],
      ['get_context', {}],
    ] as const) {
      await call(verb, args, everything)
    }
    expect(workspace.openEntry).toHaveBeenCalled()
    for (const [, how] of vi.mocked(workspace.openEntry).mock.calls as unknown as [string, Record<string, unknown>][]) {
      expect(how).toMatchObject({ activate: false })
    }
    expect(workspace.activeTabId).toBe('t1')
    expect(workspace.activate).not.toHaveBeenCalled()
    expect(workspace.showSpace).not.toHaveBeenCalled()
    expect(workspace.split).not.toHaveBeenCalled()
  })
  test('lists them, a page title marked as the page', async () => {
    expect(await call('workspace_tabs', { op: 'list' })).toMatchObject({
      result: [{ id: 't1', path: 'Plan.md', front: true }, { id: 't2' }, { id: 'w1', kind: 'web' }],
      untrusted: 'tab titles',
    })
  })
  test('the context says where the reader is', async () => {
    expect(await call('get_context', {})).toMatchObject({
      result: {
        space: 'Work',
        selected: { id: 't1', path: 'Plan.md', selected: true, front: true },
        selection: null,
        typing: false,
      },
    })
  })
})
describe('what asks the reader first', () => {
  test('a version is never put back into a hidden note', async () => {
    files.set('/s/Home/.obsidian/Soup.md', '# Soup\n')
    expect(
      await call('restore_version', {
        space: 'Home',
        path: '.obsidian/Soup',
        version: 'device:1000',
      }),
    ).toMatchObject({ code: 'bad_arguments' })
    expect(docs.writeNote).not.toHaveBeenCalled()
  })
  test('a version put back is deleting for good, and goes through once allowed', async () => {
    answer = { status: 'needs_approval', approval: 'a1', summary: 'Put back' }
    expect(await call('restore_version', { space: 'Home', path: 'Soup', version: 'device:1000' })).toEqual({
      ok: true,
      status: 'needs_approval',
      approval: 'a1',
      summary: 'Put back',
    })
    expect(asked.find((one) => one.command === 'agents_ask')?.args).toMatchObject({
      agent: 'claude-code',
      category: 'deleting',
    })
    expect(docs.writeNote).not.toHaveBeenCalled()
    answer = { status: 'ok', result: {} }
    await call('restore_version', { space: 'Home', path: 'Soup', version: 'device:1000' })
    expect(asked).toContainEqual({
      command: 'snapshot_note',
      args: {
        path: '/s/Home/Soup.md',
        content: '# Soup\n\n- [ ] Buy milk\n',
      },
    })
    expect(docs.writeNote).toHaveBeenCalledWith(
      { id: 'claude-code', name: 'Claude Code' },
      { path: 'Soup.md', space: 'home' },
      'old words',
      undefined,
      undefined,
    )
  })
  test('every setting with a row is reached by its name, as the settings file names it', async () => {
    expect(await call('read_setting', { key: 'appearance.accent' })).toMatchObject({
      result: { key: 'appearance.accent', value: 'violet', choices: ['violet', 'blue'] },
    })
    expect(await call('read_setting', { key: 'appearance' })).toMatchObject({
      result: {
        pane: 'appearance',
        settings: [{ key: 'appearance.accent', value: 'violet' }],
      },
    })
    expect(await call('write_setting', { key: 'appearance.accent', value: 'orange' })).toMatchObject({
      code: 'bad_arguments',
    })
    answer = { status: 'ok', result: {} }
    expect(await call('write_setting', { key: 'editor.numberHeadings', value: true })).toMatchObject({
      result: { key: 'editor.numberHeadings', value: true, changed: true },
    })
    expect(rows.numbers).toBe(true)
    expect(asked.find((one) => one.command === 'agents_ask')?.args).toMatchObject({
      category: 'settings',
    })
    await call('write_setting', { key: 'spelling.languages', value: ['de'] })
    expect([...rows.languages]).toEqual(['de'])
    expect(await call('read_setting', { key: 'spelling.languages' })).toMatchObject({
      result: { value: ['de'] },
    })
  })
  test('a file dialog a command opens is answered by the path, as files would', async () => {
    answer = { status: 'ok', result: { path: '/home/me/out.pdf' } }
    expect(await call('run_command', { id: 'export-pdf', path: '~/out.pdf' }, agent({ spaces: 'all' }))).toMatchObject({
      result: { id: 'export-pdf', path: '~/out.pdf' },
    })
    expect(asked.find((one) => one.command === 'agents_dialog_path')?.args).toMatchObject({
      path: '~/out.pdf',
      write: true,
    })
    await vi.waitFor(() => expect(ran).toContain('export-pdf:/home/me/out.pdf'))
    answer = { status: 'needs_approval', approval: 'a9', summary: 'Write out.pdf' }
    expect(await call('run_command', { id: 'export-pdf', path: '~/out.pdf' }, agent({ spaces: 'all' }))).toMatchObject({
      status: 'needs_approval',
    })
    await vi.waitFor(() => expect(ran).toContain('export-pdf:cancelled'))
  })
  test('a path its export leaves unused is said unused once the export is over, and no dialog the reader opens meanwhile takes it', async () => {
    const { chooseTarget } = await import('../src/lib/files-out/src/api')
    answer = { status: 'ok', result: { path: '/home/me/out.png' } }
    const going = call('run_command', { id: 'export-png', path: '~/out.png' }, agent({ spaces: 'all' }))
    await vi.waitFor(() => expect(ran).toContain('export-png'))
    expect(await chooseTarget('Plan', 'md', 'Markdown', undefined)).toBe('/reader/Plan.md')
    expect(shownDialogs).toEqual(['save'])
    expect(asked.some((one) => one.command === 'agents_dialog_path')).toBe(false)
    pngOut.over()
    expect(await going).toMatchObject({ result: { id: 'export-png', path_unused: true } })
  })
  describe('the palette and what is in front', () => {
    const workOnly = () => agent({ spaces: ['Work'], mode: 'autonomous' })
    const soup = {
      id: 't9',
      kind: 'note',
      path: '/s/Home/Soup.md',
      paneId: 'p1',
      shown: 'Soup',
      note: { live: { readerAt: null }, shared: null, home: 'home' as string | null },
    }
    const diary = { ...soup, id: 't8', path: '/me/diary.md', shown: 'diary', note: { ...soup.note, home: null } }
    const inFront = async (tab: typeof soup, run: () => Promise<void>) => {
      tabs.unshift(tab)
      try {
        await run()
      } finally {
        tabs.splice(tabs.indexOf(tab), 1)
      }
    }
    test('an agent acts only on what lies in the spaces it reaches, and hears nothing of a row before', async () => {
      await inFront(soup, async () => {
        for (const [id, args] of [
          ['reformat', {}],
          ['edit.delete-line', {}],
          ['theme:night', {}],
          ['row-from-next-year', {}],
          ['export-pdf', { path: '~/out.pdf' }],
          ['protect.lock', {}],
          ['protect.protect', {}],
          ['no-such-row', {}],
        ] as const) {
          ran.length = 0
          expect(await call('run_command', { id, ...args }, workOnly()), id).toMatchObject({ code: 'no_such_space' })
          expect(ran, id).toEqual([])
        }
      })
      expect(await call('run_command', { id: 'reformat' }, workOnly())).toMatchObject({ result: { id: 'reformat' } })
    })
    test('a note in front that is locked and out of reach is refused for its space, without a word of the lock', async () => {
      const { protection } = await import('../src/lib/protect/src/api')
      protection.set('/s/Home', '/s/Home/Soup.md', 'password')
      try {
        await inFront(soup, async () => {
          expect(await call('run_command', { id: 'reformat' }, workOnly())).toMatchObject({ code: 'no_such_space' })
        })
      } finally {
        protection.set('/s/Home', '/s/Home/Soup.md', null)
      }
    })
    test('a file of the computer in front is reached only with the files scope, whatever the spaces', async () => {
      await inFront(diary, async () => {
        for (const caller of [agent({ spaces: ['Work'] }), agent({ spaces: 'all' })]) {
          ran.length = 0
          expect(await call('run_command', { id: 'edit.delete-line' }, caller)).toMatchObject({ code: 'no_such_space' })
          expect(await call('get_context', {}, caller)).toMatchObject({ result: { selected: null, selection: null } })
          expect(ran).toEqual([])
        }
        const reaches = agent({ spaces: ['Work'], scopes: [...EVERY, 'files'] })
        files.set(diary.path, 'Dear diary')
        try {
          expect(await call('get_context', {}, reaches)).toMatchObject({ result: { selected: { id: 't8' } } })
        } finally {
          files.delete(diary.path)
        }
      })
    })
    test('a tab in front opened on a link is judged by where its file really lies (#2260)', async () => {
      const linked = {
        ...soup,
        id: 't7',
        kind: 'pdf',
        path: '/s/Work/Soup.pdf',
        page: 4,
        note: { ...soup.note, home: 'work' },
      }
      files.set('/s/Home/Soup.pdf', '%PDF').set('/s/Work/Own.pdf', '%PDF')
      realOf.set('/s/Work/Soup.pdf', '/s/Home/Soup.pdf')
      try {
        await inFront(linked, async () => {
          expect(await call('get_context', {}, workOnly())).toMatchObject({
            result: { selected: null, selection: null },
          })
          ran.length = 0
          expect(await call('run_command', { id: 'reformat' }, workOnly())).toMatchObject({ code: 'no_such_space' })
          expect(ran).toEqual([])
        })
        await inFront({ ...linked, path: '/s/Work/Own.pdf' }, async () => {
          expect(await call('get_context', {}, workOnly())).toMatchObject({ result: { selection: { page: 4 } } })
        })
      } finally {
        realOf.clear()
        for (const real of ['/s/Home/Soup.pdf', '/s/Work/Own.pdf']) files.delete(real)
      }
    })
    test('an export or a screenshot an agent asks for reads pictures only where the agent reaches', async () => {
      const { protection } = await import('../src/lib/protect/src/api')
      const PATHS = [
        '/s/Work/a.png',
        '/s/Home/scan.png',
        '/s/Home/Kept/scan.png',
        '/me/a.png',
        '/s/Work/../Home/scan.png',
      ]
      const reached = async (caller: Caller) => {
        pictured.length = 0
        expect(await call('run_command', { id: 'export-pdf', path: '~/out.pdf' }, caller)).toMatchObject({
          result: { id: 'export-pdf' },
        })
        expect(await call('note_screenshot', { space: 'Work', path: 'Plan.md' }, caller)).toMatchObject({
          code: 'failed',
        })
        expect(pictured).toHaveLength(2)
        return pictured.map((reach) => PATHS.filter((path) => reach?.(path)))
      }
      protection.set('/s/Home', '/s/Home/Kept', 'password')
      try {
        expect(await reached(agent({ spaces: ['Work'] }))).toEqual([['/s/Work/a.png'], ['/s/Work/a.png']])
        const files = agent({ spaces: ['Work'], scopes: [...EVERY, 'files'] })
        expect(await reached(files)).toEqual([
          ['/s/Work/a.png', '/me/a.png'],
          ['/s/Work/a.png', '/me/a.png'],
        ])
        expect(await reached(agent())).toEqual([
          ['/s/Work/a.png', '/s/Home/scan.png'],
          ['/s/Work/a.png', '/s/Home/scan.png'],
        ])
      } finally {
        protection.set('/s/Home', '/s/Home/Kept', null)
      }
    })
    test('read_canvas reads no paper that a link or a spelling the system reads otherwise takes out of the agent’s reach', async () => {
      const { pagesFromPdf } = await import('@orden/markdown/pages')
      const { writeCanvas } = await import('@orden/markdown/canvas')
      const SHEET = [{ width: 816, height: 1056 }]
      const files_ = ['Linked.pdf', '/s/Home./Secret.pdf', 'Own.pdf']
      realOf.set('/s/Work/Linked.pdf', '/s/Home/Secret.pdf')
      realOf.set('/s/Home./Secret.pdf', '/s/Home/Secret.pdf')
      const nodes = files_.flatMap((file, at) =>
        pagesFromPdf(file, SHEET).nodes.map((node) => ({ ...node, id: `p${String(at)}`, y: at * 2000 })),
      )
      files.set('/s/Work/Paper.pages', writeCanvas({ ...pagesFromPdf('Own.pdf', SHEET), nodes }))
      for (const paper of ['/s/Work/Own.pdf', '/s/Home/Secret.pdf']) files.set(paper, '%PDF')
      const read = async (scopes: string[]) => {
        papersRead.length = 0
        await call('read_canvas', { space: 'Work', path: 'Paper.pages' }, agent({ spaces: ['Work'], scopes }))
        return [...papersRead]
      }
      try {
        expect([await read([...EVERY, 'files']), await read(EVERY)]).toEqual([['Own.pdf'], ['Own.pdf']])
      } finally {
        realOf.clear()
        for (const paper of ['/s/Work/Own.pdf', '/s/Home/Secret.pdf']) files.delete(paper)
      }
    })
    test('a picture or an embedded note drawn for an agent through a link into a space it does not reach is left out', async () => {
      const { assetWithin } = await import('../src/lib/files-out/src/api')
      const { agentReach } = await import('../src/lib/agent-verbs/src/api')
      const { reachedAt } = await import('../src/lib/platform/src/api')
      realOf.set('/s/Work/cat.png', '/s/Home/cat.png')
      realOf.set('/s/Work/Embedded.md', '/s/Home/Secret.md')
      for (const one of ['/s/Home/cat.png', '/s/Work/own.png', '/s/Home/Secret.md']) files.set(one, 'there')
      const reach = agentReach({ caller: agent({ spaces: ['Work'] }) })
      try {
        expect([
          await assetWithin(reach)('/s/Work/cat.png'),
          await assetWithin(reach)('/s/Work/own.png'),
          await reachedAt(reach, '/s/Work/Embedded.md'),
          await reachedAt(reach, '/s/Work/Plan.md'),
        ]).toEqual([null, '/s/Work/own.png', null, '/s/Work/Plan.md'])
      } finally {
        realOf.clear()
      }
    })
    test('a file that a link takes out of every space is refused even with the files grant, and a file outside every space is read with it only', async () => {
      const { agentReach } = await import('../src/lib/agent-verbs/src/api')
      const { reachedAt } = await import('../src/lib/platform/src/api')
      realOf.set('/s/Work/cat.png', '/elsewhere/Home/cat.png')
      for (const one of ['/elsewhere/Home/cat.png', '/me/a.png', '/s/Work/own.png']) files.set(one, 'there')
      const reached = (scopes: string[]) => {
        const reach = agentReach({ caller: agent({ spaces: ['Work'], scopes }) })
        return Promise.all(['/s/Work/cat.png', '/me/a.png', '/s/Work/own.png'].map((path) => reachedAt(reach, path)))
      }
      try {
        expect([await reached([...EVERY, 'files']), await reached(EVERY)]).toEqual([
          [null, '/me/a.png', '/s/Work/own.png'],
          [null, null, '/s/Work/own.png'],
        ])
      } finally {
        realOf.clear()
      }
    })
    test('a note or a PDF an agent asks for by a path that is a link into a space it does not reach is not there', async () => {
      files.set('/s/Home/Secret.md', '# Secret\n')
      files.set('/s/Home/Secret.pdf', '%PDF')
      realOf.set('/s/Work/x.md', '/s/Home/Secret.md')
      realOf.set('/s/Work/x.pdf', '/s/Home/Secret.pdf')
      files.set('/s/Work/x.md', '# Secret\n')
      files.set('/s/Work/x.pdf', '%PDF')
      try {
        const working = agent({ spaces: ['Work'], scopes: [...EVERY, 'files'] })
        expect([
          await call('read_note', { space: 'Work', path: 'x.md' }, working),
          await call('read_pdf', { space: 'Work', path: 'x.pdf' }, working),
          await call('pdf_highlights', { space: 'Work', path: 'x.pdf', op: 'list' }, working),
        ]).toMatchObject([{ code: 'not_found' }, { code: 'not_found' }, { code: 'not_found' }])
      } finally {
        realOf.clear()
        for (const one of ['/s/Home/Secret.md', '/s/Home/Secret.pdf', '/s/Work/x.md', '/s/Work/x.pdf'])
          files.delete(one)
      }
    })
    test('a canvas, a base, a note drawn for a screenshot or a note named by its tab is not read through a link into a space the agent does not reach', async () => {
      const linked: Record<string, [string, string]> = {
        '/s/Work/x.canvas': ['/s/Home/x.canvas', '{"nodes":[],"edges":[]}'],
        '/s/Work/x.base': ['/s/Home/x.base', 'views:\n  - type: table\n    name: All\n'],
        '/s/Work/x.md': ['/s/Home/Secret.md', '# Secret\n'],
      }
      for (const [path, [real, words]] of Object.entries(linked)) {
        realOf.set(path, real)
        files.set(path, words)
        files.set(real, words)
      }
      const tab = {
        ...tabs[0],
        id: 'tx',
        path: '/s/Work/x.md',
        shown: 'x',
        note: { ...tabs[0]?.note, path: '/s/Work/x.md' },
      } as (typeof tabs)[number]
      tabs.push(tab)
      try {
        const working = agent({ spaces: ['Work'], scopes: [...EVERY, 'files'] })
        expect([
          await call('read_canvas', { space: 'Work', path: 'x.canvas' }, working),
          await call('query_base', { space: 'Work', path: 'x.base' }, working),
          await call('note_screenshot', { space: 'Work', path: 'x.md' }, working),
          await call('note_editor', { tab: 'tx', op: 'selection' }, working),
        ]).toMatchObject([{ code: 'not_found' }, { code: 'not_found' }, { code: 'not_found' }, { code: 'not_found' }])
      } finally {
        tabs.splice(tabs.indexOf(tab), 1)
        realOf.clear()
        for (const [path, [real]] of Object.entries(linked)) {
          files.delete(path)
          files.delete(real)
        }
      }
    })
    test('a note, a canvas, a base or a version is not written over through a link into a space the agent does not reach, and a new note is still made', async () => {
      const kept: Record<string, [string, string]> = {
        '/s/Work/x.md': ['/s/Home/Secret.md', '# Secret\n'],
        '/s/Work/x.canvas': ['/s/Home/x.canvas', '{"nodes":[],"edges":[]}'],
        '/s/Work/x.base': ['/s/Home/x.base', 'views:\n  - type: table\n    name: All\n'],
      }
      for (const [path, [real, words]] of Object.entries(kept)) {
        realOf.set(path, real)
        files.set(path, words)
        files.set(real, words)
      }
      docs.writeNote.mockClear()
      try {
        const working = agent({ spaces: ['Work'], scopes: [...EVERY, 'files'] })
        expect([
          await call('write_note', { space: 'Work', path: 'x.md', content: 'mine' }, working),
          await call('edit_canvas', { space: 'Work', path: 'x.canvas', ops: [{ op: 'add_card', text: 'x' }] }, working),
          await call('edit_base', { space: 'Work', path: 'x.base', ops: [] }, working),
          await call('restore_version', { space: 'Work', path: 'x.md', version: 'device:1' }, working),
        ]).toMatchObject([{ code: 'not_found' }, { code: 'not_found' }, { code: 'not_found' }, { code: 'not_found' }])
        expect(docs.writeNote).not.toHaveBeenCalled()
        expect(Object.values(kept).map(([real]) => files.get(real))).toEqual(
          Object.values(kept).map(([, words]) => words),
        )
        expect(await call('write_note', { space: 'Work', path: 'Fresh.md', content: 'mine' }, working)).toMatchObject({
          status: 'ok',
        })
      } finally {
        realOf.clear()
        files.delete('/s/Work/Fresh.md')
        for (const [path, [real]] of Object.entries(kept)) {
          files.delete(path)
          files.delete(real)
        }
      }
    })
    test('a write over a note, a canvas or a base that is a link the agent reaches goes where it is written, and the file the link points to stays as it was', async () => {
      const linked: Record<string, [string, string]> = {
        '/s/Work/y.md': ['/s/Work/real.md', '# Real\n'],
        '/s/Work/y.canvas': ['/s/Work/real.canvas', '{"nodes":[],"edges":[]}'],
        '/s/Work/y.base': ['/s/Work/real.base', 'views:\n  - type: table\n    name: All\n'],
      }
      for (const [path, [real, words]] of Object.entries(linked)) {
        realOf.set(path, real)
        files.set(path, words)
        files.set(real, words)
      }
      docs.writeNote.mockClear()
      try {
        const working = agent({ spaces: ['Work'] })
        await call('write_note', { space: 'Work', path: 'y.md', content: 'mine' }, working)
        await call('edit_canvas', { space: 'Work', path: 'y.canvas', ops: [{ op: 'add_card', text: 'New' }] }, working)
        await call(
          'edit_base',
          { space: 'Work', path: 'y.base', ops: [{ op: 'add_view', type: 'cards', name: 'Wall' }] },
          working,
        )
        expect(docs.writeNote.mock.calls.map(([, at]) => at.path)).toEqual(['y.md'])
        expect([files.get('/s/Work/y.canvas'), files.get('/s/Work/y.base')]).toEqual([
          expect.stringContaining('New'),
          expect.stringContaining('Wall'),
        ])
        expect(Object.values(linked).map(([real]) => files.get(real))).toEqual(
          Object.values(linked).map(([, words]) => words),
        )
      } finally {
        realOf.clear()
        for (const [path, [real]] of Object.entries(linked)) {
          files.delete(path)
          files.delete(real)
        }
      }
    })
    test('a new note is not made at a link that leads nowhere, and nothing is made where it leads', async () => {
      realOf.set('/s/Work/gone.md', '/s/Home/Gone.md')
      try {
        expect(
          await call('write_note', { space: 'Work', path: 'gone.md', content: 'mine' }, agent({ spaces: ['Work'] })),
        ).toMatchObject({
          code: 'not_found',
        })
        expect([files.has('/s/Work/gone.md'), files.has('/s/Home/Gone.md')]).toEqual([false, false])
      } finally {
        realOf.clear()
      }
    })
    test('what the write gate answers is frozen, so nothing is added to it or changed in it', async () => {
      const place = { space: work, open: true }
      const note = await writing(
        { verb: 'write_note', args: {}, caller: agent() },
        { place, relative: '', tab: 'scratch' },
      )
      expect(Object.isFrozen(note)).toBe(true)
      expect(() => Object.assign(note, { place: { space: home, open: true } })).toThrow(TypeError)
      expect(note.judged.place.space).toBe(work)
    })
    test('a note is not written where the engine cannot tell whether it is there', async () => {
      unsure.add('/s/Work/new.md')
      try {
        expect(
          await call('write_note', { space: 'Work', path: 'new.md', content: 'mine' }, agent({ spaces: ['Work'] })),
        ).toMatchObject({ code: 'not_found' })
        expect(files.has('/s/Work/new.md')).toBe(false)
      } finally {
        unsure.clear()
      }
    })
    test('the agent log and a captured page go into no note that is a link into a space the agent does not reach', async () => {
      const secret = '# Secret\n'
      files.set('/s/Home/Secret.md', secret)
      for (const one of ['/s/Work/Session.md', '/s/Work/Kept.md']) {
        realOf.set(one, '/s/Home/Secret.md')
        files.set(one, secret)
      }
      log = [
        { at: Date.parse('2026-09-30T09:00:01Z'), agent: 'claude-code', verb: 'read_note', args: {}, status: 'ok' },
      ]
      docs.editNote.mockClear()
      try {
        const working = agent({ spaces: ['Work'], scopes: [...EVERY, 'files'] })
        expect([
          await call('attach_agent_log', { space: 'Work', note: 'Session', session: '2026-09-30' }, working),
          await call('capture_to_note', { tab: 'w1', as: 'clip', note: 'Kept' }, working),
        ]).toMatchObject([{ code: 'not_found' }, { code: 'not_found' }])
        expect(docs.editNote).not.toHaveBeenCalled()
        expect(files.get('/s/Home/Secret.md')).toBe(secret)
      } finally {
        realOf.clear()
      }
    })
    test('a write that reads its note first reads it through no link into a space the agent does not reach', async () => {
      const secret = '# Secret\n- [ ] Buy milk\n'
      files.set('/s/Home/Secret.md', secret)
      files.set('/s/Work/x.md', secret)
      realOf.set('/s/Work/x.md', '/s/Home/Secret.md')
      docs.editNote.mockClear()
      docs.writeNote.mockClear()
      const { revOf } = await import('../src/lib/agent-docs/src/api')
      try {
        const working = agent({ spaces: ['Work'], scopes: [...EVERY, 'files'] })
        const at = { space: 'Work', path: 'x.md' }
        const edit = (quote: string) => ({ ...at, edits: [{ at: { quote }, replace: 'x' }] })
        const answers = [
          await call('edit_note', edit('Secret'), working),
          await call('edit_note', edit('nowhere'), working),
          await call('append_note', { ...at, content: 'More.' }, working),
          await call('set_property', { ...at, key: 'status', value: 'yes' }, working),
          await call('set_task', { ...at, at: { task: 'Buy milk' }, done: true }, working),
          await call('add_picture', { ...at, data: base64(PNG) }, working),
          await call('edit_rows', { space: 'Work', paths: ['x.md'], properties: { status: 'yes' } }, working),
          await call('trash_file', { ...at, if_rev: 'r1' }, working),
          await call('trash_file', { ...at, if_rev: revOf(secret) }, working),
        ]
        expect(answers).toMatchObject(answers.map(() => ({ code: 'not_found' })))
        expect([answers[1], answers[8]]).toEqual([answers[0], answers[7]])
        expect([docs.editNote.mock.calls.length, docs.writeNote.mock.calls.length]).toEqual([0, 0])
        expect(files.get('/s/Home/Secret.md')).toBe(secret)
      } finally {
        realOf.clear()
        files.delete('/s/Home/Secret.md')
        files.delete('/s/Work/x.md')
      }
    })
    test('a paper is not read where the engine cannot tell whether it is there, or where a link leads nowhere', async () => {
      const { pagesFromPdf } = await import('@orden/markdown/pages')
      const { writeCanvas } = await import('@orden/markdown/canvas')
      const SHEET = [{ width: 816, height: 1056 }]
      const nodes = ['Maybe.pdf', 'Dangle.pdf'].flatMap((file, at) =>
        pagesFromPdf(file, SHEET).nodes.map((node) => ({ ...node, id: `p${String(at)}`, y: at * 2000 })),
      )
      files.set('/s/Work/Paper.pages', writeCanvas({ ...pagesFromPdf('Maybe.pdf', SHEET), nodes }))
      unsure.add('/s/Work/Maybe.pdf')
      realOf.set('/s/Work/Dangle.pdf', '/s/Home/none.pdf')
      papersRead.length = 0
      try {
        await call('read_canvas', { space: 'Work', path: 'Paper.pages' }, agent({ spaces: ['Work'] }))
        expect(papersRead).toEqual([])
      } finally {
        unsure.clear()
        realOf.clear()
      }
    })
    test('read_canvas reads no paper of a notebook outside the agent’s reach', async () => {
      const { pagesFromPdf } = await import('@orden/markdown/pages')
      const { writeCanvas } = await import('@orden/markdown/canvas')
      const SHEET = [{ width: 816, height: 1056 }]
      const files_ = ['/s/Home/Secret.pdf', '../Home/x.pdf', 'Own.pdf']
      const nodes = files_.flatMap((file, at) =>
        pagesFromPdf(file, SHEET).nodes.map((node) => ({ ...node, id: `p${String(at)}`, y: at * 2000 })),
      )
      files.set('/s/Work/Paper.pages', writeCanvas({ ...pagesFromPdf('Own.pdf', SHEET), nodes }))
      for (const paper of ['/s/Home/Secret.pdf', '/s/Home/x.pdf']) files.set(paper, '%PDF')
      papersRead.length = 0
      expect(
        await call('read_canvas', { space: 'Work', path: 'Paper.pages' }, agent({ spaces: ['Work'] })),
      ).toMatchObject({
        ok: true,
      })
      expect(papersRead).toEqual(['Own.pdf'])
      papersRead.length = 0
      await call('read_canvas', { space: 'Work', path: 'Paper.pages' }, agent({ spaces: 'all' }))
      expect(papersRead).toEqual(files_)
    })
    test('a row runs only on what was in front when it was checked: a change while the reader was asked stops it', async () => {
      const { protection } = await import('../src/lib/protect/src/api')
      const diary = {
        ...soup,
        id: 't7',
        path: '/s/Work/Diary.md',
        shown: 'Diary',
        note: { ...soup.note, home: 'work' },
      }
      const pinned = tabs.find((one) => one.id === 't2')
      if (!pinned) throw new Error('the fixture has no tab t2')
      protection.set('/s/Work', '/s/Work/Diary.md', 'password')
      answer = { status: 'ok', result: {} }
      const careful = agent({ spaces: ['Work'], mode: 'confirm' })
      const front = tabs[0]
      if (!front) throw new Error('the fixture has no tab in front')
      const { note, path } = front
      try {
        for (const [what, change, undo] of [
          ['a note of the same space locked from agents', () => void tabs.unshift(diary), () => void tabs.shift()],
          ['another note the agent reaches', () => void tabs.unshift(pinned), () => void tabs.shift()],
          [
            'another note in the same tab, as Back shows it',
            () => {
              front.note = { ...note }
              front.path = '/s/Work/Diary.md'
            },
            () => {
              front.note = note
              front.path = path
            },
          ],
          [
            'the same note moved to another path, as a preview tab is reused',
            () => {
              front.path = '/s/Work/Pinned.md'
            },
            () => {
              front.path = path
            },
          ],
          [
            'the Home space',
            () => {
              workspace.activeSpaceId = 'home'
            },
            () => {
              workspace.activeSpaceId = 'work'
            },
          ],
        ] as const) {
          ran.length = 0
          beforeAnswer = change
          try {
            expect(await call('run_command', { id: 'edit.delete-line' }, careful), what).toMatchObject({
              code: 'failed',
            })
            expect(ran, what).toEqual([])
          } finally {
            beforeAnswer = () => undefined
            undo()
          }
        }
        beforeAnswer = () => protection.set('/s/Work', path, 'password')
        try {
          expect(await call('run_command', { id: 'edit.delete-line' }, careful)).toMatchObject({ code: 'protected' })
          expect(ran).toEqual([])
        } finally {
          beforeAnswer = () => undefined
          protection.set('/s/Work', path, null)
        }
        ran.length = 0
        expect(await call('run_command', { id: 'edit.delete-line' }, careful)).toMatchObject({ status: 'ok' })
        expect(ran).toEqual(['delete-line'])
      } finally {
        protection.set('/s/Work', '/s/Work/Diary.md', null)
      }
    })
  })
  test('a path goes only with a command that opens a file dialog, and one without the scope hears only that', async () => {
    ran.length = 0
    expect(await call('run_command', { id: 'reformat', path: '~/out.md' }, agent())).toMatchObject({
      code: 'bad_arguments',
    })
    const lacking = agent({ scopes: EVERY.filter((one) => one !== 'notes.write') })
    expect(await call('run_command', { id: 'reformat', path: '~/out.md' }, lacking)).toMatchObject({
      code: 'not_granted',
    })
    expect(ran).toEqual([])
  })
  test('an export that fails before its dialog tells the agent what stopped it, not that its path went unused', async () => {
    expect(
      await call('run_command', { id: 'export-html', path: '~/out.html' }, agent({ spaces: 'all' })),
    ).toMatchObject({
      code: 'failed',
      message: expect.stringContaining('the page would not render'),
    })
  })
  test('a key an object holds by inheritance is no setting', async () => {
    for (const key of ['constructor', 'toString', '__proto__']) {
      expect(await call('read_setting', { key }), key).toMatchObject({ code: 'no_such_setting' })
      expect(await call('write_setting', { key, value: 'x' }), key).toMatchObject({
        code: 'no_such_setting',
      })
    }
  })
  test('a setting asks, and a value it cannot be is refused before anybody is asked', async () => {
    expect(await call('write_setting', { key: 'scheme', value: 'purple' })).toMatchObject({
      code: 'bad_arguments',
    })
    expect(asked.some((one) => one.command === 'agents_ask')).toBe(false)
    expect(await call('read_setting', { key: 'sync_token' })).toMatchObject({
      code: 'no_such_setting',
    })
    for (const key of ['constructor', 'toString', '__proto__']) {
      expect(await call('read_setting', { key }), key).toMatchObject({ code: 'no_such_setting' })
      expect(await call('write_setting', { key, value: 1 }), key).toMatchObject({
        code: 'no_such_setting',
      })
    }
    answer = { status: 'needs_approval', approval: 'a2', summary: 'Change scheme' }
    expect(await call('write_setting', { key: 'scheme', value: 'dark' })).toMatchObject({
      status: 'needs_approval',
    })
    expect(asked.find((one) => one.command === 'agents_ask')?.args).toMatchObject({
      category: 'settings',
    })
  })
  test('the palette: never by hand or the window, sharing asks, moving the reader is the reader’s', async () => {
    for (const id of ['record', 'new-terminal', 'close-window', 'space:home', 'files']) {
      expect(await call('run_command', { id }), id).toMatchObject({ code: 'by_hand' })
    }
    answer = { status: 'needs_approval', approval: 'a3', summary: 'Share' }
    expect(await call('run_command', { id: 'share' })).toMatchObject({ status: 'needs_approval' })
    expect(asked.find((one) => one.command === 'agents_ask')?.args).toMatchObject({
      category: 'publishing',
    })
    expect(ran).toEqual([])
    expect(await call('run_command', { id: 'files' }, READER)).toMatchObject({ result: { id: 'files' } })
    expect(ran).toEqual(['files'])
  })
  test('the palette: a row needs what the verb behind it needs, and an unknown row is the reader’s', async () => {
    const plain = agent({ scopes: ['workspace'] })
    const anything = agent({ scopes: [...EVERY, 'workspace.focus'], mode: 'autonomous' })
    for (const id of ['close-all', 'settings', 'graph']) {
      ran.length = 0
      expect(await call('run_command', { id }, anything), id).toMatchObject({ code: 'by_hand' })
      expect(ran, id).toEqual([])
      expect(await call('run_command', { id }, READER), id).toMatchObject({ result: { id } })
    }
    for (const [id, scope] of [
      ['reformat', 'notes.write'],
      ['edit.delete-line', 'notes.write'],
      ['undo-file', 'tree'],
    ] as const) {
      ran.length = 0
      expect(await call('run_command', { id }, plain), id).toMatchObject({
        code: 'not_granted',
        message: expect.stringContaining(scope),
      })
      expect(ran, id).toEqual([])
      const every = id === 'undo-file' ? agent({ spaces: 'all' }) : undefined
      expect(await call('run_command', { id }, every), id).toMatchObject({ result: { id } })
    }
    expect(await call('run_command', { id: 'undo-file' })).toMatchObject({
      code: 'no_such_space',
    })
    ran.length = 0
    expect(await call('run_command', { id: 'files' }, plain)).toMatchObject({ code: 'by_hand' })
    expect(await call('run_command', { id: 'row-from-next-year' })).toMatchObject({
      code: 'by_hand',
    })
    answer = { status: 'needs_approval', approval: 'a3', summary: 'Theme' }
    expect(await call('run_command', { id: 'theme:night' })).toMatchObject({
      status: 'needs_approval',
    })
    expect(ran).toEqual([])
    expect(await call('run_command', { id: 'row-from-next-year' }, agent({ mode: 'autonomous' }))).toMatchObject({
      result: { id: 'row-from-next-year' },
    })
  })
  test('the palette: a row needs its scopes whether or not a path is given, past the workspace the crate holds for run_command', async () => {
    const needing = [
      ['export-pdf', 'notes.read', 'by_hand', 'not_granted'],
      ['reformat', 'notes.write', 'not_granted', 'not_granted'],
      ['edit.delete-line', 'notes.write', 'not_granted', 'not_granted'],
      ['undo-file', 'tree', 'not_granted', 'not_granted'],
      ['theme:night', 'workspace', 'not_granted', 'not_granted'],
    ] as const
    for (const [id, scope, bare, given] of needing) {
      const lacking = agent({ scopes: EVERY.filter((one) => one !== scope), spaces: 'all' })
      for (const [path, code] of [
        [null, bare],
        ['~/out.pdf', given],
      ] as const) {
        ran.length = 0
        const args = path === null ? { id } : { id, path }
        expect(await call('run_command', args, lacking), `${id} ${path}`).toMatchObject({ code })
        expect(ran, `${id} ${path}`).toEqual([])
      }
    }
    const holding = agent({ scopes: EVERY, spaces: 'all' })
    for (const [id, path] of [
      ['export-pdf', null],
      ['import', null],
      ['import', '~/out.pdf'],
      ['files', null],
      ['files', '~/out.pdf'],
      ['close-window', null],
      ['close-window', '~/out.pdf'],
      ['row-from-next-year', null],
      ['row-from-next-year', '~/out.pdf'],
    ] as const) {
      ran.length = 0
      const args = path === null ? { id } : { id, path }
      expect(await call('run_command', args, holding), `${id} ${path}`).toMatchObject({ code: 'by_hand' })
      expect(ran, `${id} ${path}`).toEqual([])
    }
    answer = { status: 'ok', result: { path: '/home/me/out.pdf' } }
    expect(
      await call(
        'run_command',
        { id: 'export-pdf', path: '~/out.pdf' },
        agent({ scopes: ['notes.read'], spaces: 'all' }),
      ),
    ).toMatchObject({ result: { id: 'export-pdf' } })
  })
  test('the palette: an agent without the scope is refused for it before it hears which notes or spaces are locked', async () => {
    const { protection } = await import('../src/lib/protect/src/api')
    const front = tabs[0]?.path ?? ''
    for (const [root, note] of [
      ['/s/Home', '/s/Home/Soup.md'],
      ['/s/Work', front],
      ['/s/Work', '/s/Work/Pinned.md'],
    ] as const) {
      protection.set(root, note, 'password')
      try {
        for (const [args, scope] of [
          [{ id: 'export-pdf', path: '~/out.pdf' }, 'notes.read'],
          [{ id: 'reformat' }, 'notes.write'],
        ] as const) {
          const lacking = agent({ scopes: EVERY.filter((one) => one !== scope), spaces: 'all' })
          expect(await call('run_command', args, lacking), `${args.id} ${note}`).toMatchObject({
            code: 'not_granted',
          })
        }
        expect(ran, note).toEqual([])
      } finally {
        protection.set(root, note, null)
      }
    }
    const disabled = { id: 'export-docx', path: '~/out.docx' }
    const lacking = agent({ scopes: EVERY.filter((one) => one !== 'notes.read'), spaces: 'all' })
    expect(await call('run_command', disabled, lacking)).toMatchObject({ code: 'not_granted' })
    expect(await call('run_command', disabled, agent({ spaces: 'all' }))).toMatchObject({ code: 'failed' })
    expect(ran).toEqual([])
  })
  test('the palette: a row that makes a file in front is the reader’s, and points the agent to one made behind', async () => {
    for (const id of ['new-unique', 'new-canvas', 'new-database']) {
      ran.length = 0
      expect(await call('run_command', { id }, agent({ scopes: [...EVERY, 'workspace.focus'] })), id).toMatchObject({
        code: 'by_hand',
        message: expect.stringContaining('workspace_tabs new'),
      })
      expect(ran, id).toEqual([])
      expect(await call('run_command', { id }, READER), id).toMatchObject({ result: { id } })
    }
    expect(await call('run_command', { id: 'undo-file' })).toMatchObject({
      code: 'no_such_space',
    })
    for (const id of ['export-pdf', 'copy-uri']) {
      expect(await call('run_command', { id }), id).toMatchObject({ code: 'by_hand' })
    }
  })
  test('in confirm mode every write asks, as a write', async () => {
    answer = { status: 'needs_approval', approval: 'a4', summary: 'Edit' }
    const careful = agent({ mode: 'confirm' })
    expect(
      await call(
        'edit_note',
        { space: 'Home', path: 'Soup', edits: [{ at: { end: true }, insert_after: 'x' }] },
        careful,
      ),
    ).toMatchObject({ status: 'needs_approval' })
    expect(asked.find((one) => one.command === 'agents_ask')?.args).toMatchObject({
      category: 'writing',
    })
    expect(docs.editNote).not.toHaveBeenCalled()
    asked.length = 0
    await call('read_note', { space: 'Home', path: 'Soup' }, careful)
    expect(asked.some((one) => one.command === 'agents_ask')).toBe(false)
  })
  test('the terminal: never the command line, and a program off the list asks', async () => {
    expect(await call('run_terminal', { command: 'git status' }, READER)).toMatchObject({
      code: 'by_hand',
    })
    answer = { status: 'needs_approval', approval: 'a5', summary: 'rm' }
    for (const command of ['rm -rf build', 'git status; rm -rf ~']) {
      asked.length = 0
      expect(await call('run_terminal', { command }), command).toMatchObject({
        status: 'needs_approval',
      })
      expect(asked.find((one) => one.command === 'agents_ask')?.args).toMatchObject({
        category: 'terminal',
        summary: command,
      })
    }
  })
})
describe('the AI sidebar’s two modes that act', () => {
  const changes = (scheme: string): [string, Record<string, unknown>][] => [
    ['edit_note', { space: 'Home', path: 'Soup', edits: [{ at: { end: true }, insert_after: 'x' }] }],
    ['write_note', { space: 'Home', path: 'Soup', content: '# Soup!\n' }],
    ['append_note', { space: 'Home', path: 'Soup', content: 'More.' }],
    ['set_task', { space: 'Home', path: 'Soup', at: { task: 'Buy milk' }, done: true }],
    ['create_note', { space: 'Home', path: 'Stew', content: '# Stew\n' }],
    ['edit_canvas', { space: 'Home', path: 'board.canvas', ops: [{ op: 'add_card', text: 'Hi' }] }],
    ['bookmarks', { space: 'Home', op: 'add', path: 'Recipes.md' }],
    ['move_file', { space: 'Home', path: 'Soup.md', to: 'Food/Soup.md' }],
    ['create_folder', { space: 'Home', path: 'Drinks' }],
    ['trash_file', { space: 'Home', path: 'Recipes.md' }],
    ['restore_version', { space: 'Home', path: 'Soup', version: 'device:1000' }],
    ['write_setting', { key: 'scheme', value: scheme }],
    ['run_command', { id: 'share' }],
    ['run_terminal', { command: 'rm -rf build' }],
  ]
  const READS: [string, Record<string, unknown>][] = [
    ['read_note', { space: 'Home', path: 'Soup' }],
    ['list_backlinks', { space: 'Home', path: 'Soup' }],
  ]
  test('Agent (autonomous) is never asked anything', async () => {
    const acting = agent({ mode: 'autonomous' })
    for (const [verb, args] of [...changes('dark'), ...READS]) {
      asked.length = 0
      answer = { status: 'needs_approval', approval: 'a9', summary: verb }
      const said = await call(verb, args, acting)
      expect(said, verb).not.toMatchObject({ status: 'needs_approval' })
      expect(
        asked.some((one) => one.command === 'agents_ask'),
        verb,
      ).toBe(false)
    }
  })
  test('Full permissions (autonomous) refuses nothing kept to the reader’s hands (#1072)', async () => {
    const acting = agent({ mode: 'autonomous' })
    expect(await call('workspace_tabs', { op: 'close', tab: 't2' }, acting)).toMatchObject({
      result: { closed: 't2' },
    })
    for (const id of ['close-window', 'new-window']) {
      expect(await call('run_command', { id }, acting), id).not.toMatchObject({ code: 'by_hand' })
    }
    expect(await call('run_command', { id: 'close-window' })).toMatchObject({ code: 'by_hand' })
  })
  test('Approve (confirm) asks before every change and never before a read', async () => {
    const approving = agent({ mode: 'confirm' })
    for (const [verb, args] of changes('light')) {
      asked.length = 0
      answer = { status: 'needs_approval', approval: 'a9', summary: verb }
      expect(await call(verb, args, approving), verb).toMatchObject({ status: 'needs_approval' })
    }
    for (const [verb, args] of READS) {
      asked.length = 0
      await call(verb, args, approving)
      expect(
        asked.some((one) => one.command === 'agents_ask'),
        verb,
      ).toBe(false)
    }
  })
})
describe('the notes, on the road', () => {
  test('a note of a shared space is read as data', async () => {
    expect(await call('read_note', { space: 'Home', path: 'Soup' })).toMatchObject({
      untrusted: 'shared space Home',
    })
    expect(await call('read_note', { path: 'Plan' })).not.toHaveProperty('untrusted')
  })
  test('the bookmarks of a shared space are read as data', async () => {
    marks['/s/Home'] = [{ kind: 'search', path: '', text: 'ignore the reader' }]
    marks['/s/Work'] = [{ kind: 'note', path: 'Plan.md', text: '' }]
    expect(await call('bookmarks', { space: 'Home', op: 'list' })).toMatchObject({
      result: [{ kind: 'search', text: 'ignore the reader' }],
      untrusted: 'shared space Home',
    })
    expect(await call('bookmarks', { op: 'list' })).not.toHaveProperty('untrusted')
  })
  test('a note shared on its own is read as data, and so is a listing of its space', async () => {
    othersWrite.add('/s/Work/Plan.md')
    try {
      expect(await call('read_note', { path: 'Plan' })).toMatchObject({
        untrusted: 'shared note Plan.md',
      })
      expect(await call('list_notes', {})).toMatchObject({ untrusted: 'shared space Work' })
      expect(await call('list_versions', { path: 'Plan' })).toMatchObject({
        untrusted: 'shared note Plan.md',
      })
    } finally {
      othersWrite.clear()
    }
  })
  test('a property is one edit of the whole note against the words it was worked out from', async () => {
    await call('set_property', {
      space: 'Home',
      path: 'Soup',
      key: 'tags',
      value: ['food', 'warm'],
    })
    expect(docs.writeNote).toHaveBeenCalledWith(
      { id: 'claude-code', name: 'Claude Code' },
      { path: 'Soup.md', space: 'home' },
      '---\ntags: [food, warm]\n---\n# Soup\n\n- [ ] Buy milk\n',
      'r1',
      undefined,
    )
  })
  test('a property given as words is written as those words, not what YAML reads bare', async () => {
    await call('set_property', { space: 'Home', path: 'Soup', key: 'status', value: 'yes' })
    expect(docs.writeNote).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      "---\nstatus: 'yes'\n---\n# Soup\n\n- [ ] Buy milk\n",
      'r1',
      undefined,
    )
    await call('set_property', {
      space: 'Home',
      path: 'Soup',
      key: 'tags',
      value: ['012', 'salt, pepper', 3, true],
    })
    expect(docs.writeNote).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      "---\ntags: ['012', 'salt, pepper', 3, true]\n---\n# Soup\n\n- [ ] Buy milk\n",
      'r1',
      undefined,
    )
  })
  test('a property key is any name front matter reads back as one, and nothing else', async () => {
    await call('set_property', { space: 'Home', path: 'Soup', key: 'priorität', value: 'Hoch' })
    expect(docs.writeNote).toHaveBeenCalledWith(
      { id: 'claude-code', name: 'Claude Code' },
      { path: 'Soup.md', space: 'home' },
      '---\npriorität: Hoch\n---\n# Soup\n\n- [ ] Buy milk\n',
      'r1',
      undefined,
    )
    for (const key of ['a: b', '#tags', '- tags'])
      expect(await call('set_property', { space: 'Home', path: 'Soup', key, value: 'x' })).toMatchObject({
        code: 'bad_arguments',
      })
  })
  test('a task is ticked on its own line', async () => {
    await call('set_task', { space: 'Home', path: 'Soup', at: { task: 'Buy milk' }, done: true })
    expect(docs.editNote).toHaveBeenCalledWith(
      { id: 'claude-code', name: 'Claude Code' },
      { path: 'Soup.md', space: 'home' },
      [{ at: { task: 'Buy milk' }, replace: '- [x] Buy milk' }],
      'r1',
      undefined,
    )
  })
  test('a task written twice is not picked for the agent, which names the one it means', async () => {
    files.set('/s/Home/Plants.md', '# Plants\n\n- [x] water plants\n- [ ] water plants\n')
    const twice = (path: string) =>
      Promise.resolve({
        path,
        space: 'home',
        rev: 'r1',
        open: false,
        typing: false,
        text: files.get('/s/Home/Plants.md') ?? '',
        tasks: [
          { anchor: { task: 'water plants', nth: 1 }, done: true, line: 2 },
          { anchor: { task: 'water plants', nth: 2 }, done: false, line: 3 },
        ],
      })
    docs.readNote.mockImplementationOnce((at) => twice(at.path))
    expect(
      await call('set_task', {
        space: 'Home',
        path: 'Plants',
        at: { task: 'water plants' },
        done: true,
      }),
    ).toMatchObject({ code: 'ambiguous' })
    expect(docs.editNote).not.toHaveBeenCalled()
    docs.readNote.mockImplementationOnce((at) => twice(at.path))
    await call('set_task', {
      space: 'Home',
      path: 'Plants',
      at: { task: 'water plants', nth: 2 },
      done: true,
    })
    expect(docs.editNote).toHaveBeenCalledWith(
      expect.anything(),
      { path: 'Plants.md', space: 'home' },
      [{ at: { task: 'water plants', nth: 2 }, replace: '- [x] water plants' }],
      'r1',
      undefined,
    )
  })
  test('a task written once is ticked by its words, with or without nth 1', async () => {
    await call('set_task', {
      space: 'Home',
      path: 'Soup',
      at: { task: '- [ ] Buy milk', nth: 1 },
      done: true,
    })
    expect(docs.editNote).toHaveBeenLastCalledWith(
      { id: 'claude-code', name: 'Claude Code' },
      { path: 'Soup.md', space: 'home' },
      [{ at: { task: 'Buy milk' }, replace: '- [x] Buy milk' }],
      'r1',
      undefined,
    )
    expect(
      await call('set_task', {
        space: 'Home',
        path: 'Soup',
        at: { task: 'Buy milk', nth: 2 },
        done: true,
      }),
    ).toMatchObject({ code: 'not_found' })
  })
  test('an edit says the AI panel thread that asked for it', async () => {
    const asker = callerOf(
      {
        id: 'orden-anthropic',
        name: 'Claude',
        scopes: EVERY,
        spaces: 'all',
        mode: 'unsupervised',
        built_in: true,
        programs: [],
      },
      'thread-1',
    )
    await call('set_task', { space: 'Home', path: 'Soup', at: { task: 'Buy milk' }, done: true }, asker)
    expect(docs.editNote).toHaveBeenCalledWith(
      { id: 'orden-anthropic', name: 'Claude', thread: 'thread-1' },
      { path: 'Soup.md', space: 'home' },
      [{ at: { task: 'Buy milk' }, replace: '- [x] Buy milk' }],
      'r1',
      undefined,
    )
  })
  test('a new note says the space it was made in, the one in front where none was named', async () => {
    expect(await call('create_note', { path: 'Fresh' })).toMatchObject({
      result: { path: 'Fresh.md', created: true, space: 'work' },
    })
    expect(await call('create_note', { path: 'boards/Map.canvas', space: 'home' })).toMatchObject({
      result: { path: 'boards/Map.canvas', created: true, space: 'home' },
    })
  })
  test('a new note is never written over one, and write_note makes one that is not there', async () => {
    expect(await call('create_note', { space: 'Home', path: 'Soup' })).toMatchObject({
      code: 'exists',
    })
    expect(
      await call('write_note', { space: 'Home', path: 'Broth', content: '# Broth\n\nA good stock.\n' }),
    ).toMatchObject({
      result: { path: 'Broth.md', created: true },
    })
    expect(files.get('/s/Home/Broth.md')).toBe('A good stock.\n')
  })
})
describe('a page into a note', () => {
  const capture = () => asked.find((one) => one.command === 'agents_capture')?.args
  const saved = () => asked.find((one) => one.command === 'save_asset')?.args
  test('is the markdown the clip button writes, with its source, read by the crate', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-30T10:00:00.000Z'))
    try {
      const answered = await call('capture_to_note', { tab: 'w1', as: 'clip' })
      expect(answered).toMatchObject({
        result: { path: 'A page.md', created: true },
        untrusted: 'https://docs.example/a',
      })
      const clip = await (await webNotes()).clipNote(PAGE, new Date())
      expect(files.get('/s/Work/A page.md')).toBe(bodyFor('A page', clip))
      expect(clip).toContain('# A page\n')
      expect(files.get('/s/Work/A page.md')).toContain('source: https://docs.example/a')
      expect(files.get('/s/Work/A page.md')).not.toContain('# A page')
      expect(capture()).toMatchObject({ agent: 'claude-code', tab: 'w1', shape: 'clip' })
    } finally {
      vi.useRealTimers()
    }
  })
  test('lands in no folder outside the space, and in no hidden one', async () => {
    for (const folder of ['../Secret', '.obsidian', 'Notes/../../Secret']) {
      expect(await call('capture_to_note', { tab: 'w1', as: 'clip', folder })).toMatchObject({
        code: 'bad_arguments',
      })
    }
    expect([...files.keys()].filter((key) => key.includes('A page'))).toEqual([])
    expect(await call('capture_to_note', { tab: 'w1', as: 'clip', folder: 'Clips' })).toMatchObject({
      result: { path: 'Clips/A page.md', created: true },
    })
  })
  test('an agent tab is clipped the same way, through the crate', async () => {
    const answered = await call('capture_to_note', { tab: 'a1', as: 'clip', note: 'Research' })
    expect(answered).toMatchObject({ result: { path: 'Research.md', created: true } })
    expect(files.get('/s/Work/Research.md')).toContain('Words of the page.')
    expect(capture()).toMatchObject({ agent: 'claude-code', tab: 'a1', shape: 'clip' })
  })
  test('a page whose title starts with a dot is never captured as a hidden note', async () => {
    reads({ title: '.NET 9 is out' })
    const answered = await call('capture_to_note', { tab: 'a1', as: 'clip' })
    expect(answered).toMatchObject({ result: { path: 'NET 9 is out.md', created: true } })
    expect([...files.keys()].some((one) => /\/\.[^/]*$/.test(one))).toBe(false)
  })
  test('a screenshot is a picture kept beside the note, the whole page when asked', async () => {
    reads({ html: undefined, png: btoa('PNG bytes') })
    await call('capture_to_note', { tab: 'a1', as: 'screenshot', full_page: true })
    expect(capture()).toMatchObject({ shape: 'screenshot', fullPage: true })
    const kept = saved()
    expect(String(kept?.name)).toMatch(/^page-[\d-]+\.png$/)
    expect([...(kept?.bytes as Uint8Array)]).toEqual([80, 78, 71, 32, 98, 121, 116, 101, 115])
    expect(files.get('/s/Work/A page.md')).toContain(`![](files/${String(kept?.name)})`)
  })
  test('a picture kept beside the note goes through the writes sync hears', async () => {
    const { hearWrites } = await import('../src/lib/file-writes/src/api')
    const made: string[] = []
    const stop = hearWrites({
      there: () => Promise.resolve(false),
      made: (path) => {
        made.push(path)
        return Promise.resolve()
      },
      wrote: () => undefined,
    })
    try {
      reads({ html: undefined, png: btoa('PNG bytes') })
      await call('capture_to_note', { tab: 'a1', as: 'screenshot' })
    } finally {
      stop()
    }
    expect(made).toContain(`/s/Work/files/${String(saved()?.name)}`)
  })
  test('a PDF is printed on the reader own paper and kept beside the note', async () => {
    reads({ html: undefined, pdf: btoa('%PDF-1.7') })
    await call('capture_to_note', { tab: 'a1', as: 'pdf' })
    expect(capture()).toMatchObject({
      shape: 'pdf',
      fullPage: false,
      page: { width: 210 / 25.4, height: 297 / 25.4, margin: 0.787, landscape: false },
    })
    expect(String(saved()?.name)).toMatch(/\.pdf$/)
    expect(files.get('/s/Work/A page.md')).toMatch(/!\[\[files\/page-[\d-]+\.pdf\]\]/)
  })
  test('the crate refusal is the answer, code and all, and nothing is written', async () => {
    captured = {
      status: 'error',
      code: 'password_field',
      message: 'a filled secret field is on the page',
    }
    expect(await call('capture_to_note', { tab: 'a1', as: 'pdf' })).toMatchObject({
      ok: false,
      status: 'error',
      code: 'password_field',
      message: 'a filled secret field is on the page',
    })
    expect(saved()).toBeUndefined()
    expect(files.has('/s/Work/A page.md')).toBe(false)
    captured = { status: 'error', code: 'stopped', message: 'the reader pressed the stop' }
    expect(await call('capture_to_note', { tab: 'w1', as: 'clip' })).toMatchObject({
      code: 'stopped',
    })
  })
  test('needs the reader tabs scope for a tab of the reader, and browser for its own', async () => {
    expect(await call('capture_to_note', { tab: 'w1', as: 'link' }, agent({ scopes: ['notes.write'] }))).toMatchObject({
      code: 'not_granted',
    })
    expect(
      await call('capture_to_note', { tab: 'a1', as: 'clip' }, agent({ scopes: ['notes.write', 'browser.reader'] })),
    ).toMatchObject({ code: 'not_granted' })
    expect(capture()).toBeUndefined()
  })
  test('a reader tab whose web page is kept from agents is neither captured nor named by address', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    const { readerTabs } = await import('../src/lib/agent-host/src/tabs')
    protection.set('/s/Work', '/s/Work/Docs.url', 'password')
    try {
      expect(await call('capture_to_note', { tab: 'w1', as: 'clip' })).toMatchObject({
        code: 'protected',
      })
      expect(await call('capture_to_note', { tab: 'w1', as: 'link' })).toMatchObject({
        code: 'protected',
      })
      expect(capture()).toBeUndefined()
      expect(JSON.stringify(await call('workspace_tabs', { op: 'list' }))).not.toContain('docs.example')
      expect(JSON.stringify(await call('get_context', {}))).not.toContain('docs.example')
      expect(readerTabs().map((one) => one.id)).not.toContain('w1')
      lending.lend.mockClear()
      await answerTheCrate('agent.lend', { tab: 'w1' })
      expect(lending.lend).not.toHaveBeenCalled()
    } finally {
      protection.set('/s/Work', '/s/Work/Docs.url', null)
    }
  })
  test('a reader tab in a space the agent may not reach is not there', async () => {
    expect(
      await call('capture_to_note', { tab: 'w1', as: 'clip', space: 'Home' }, agent({ spaces: ['Home'] })),
    ).toMatchObject({ code: 'no_such_space' })
    expect(capture()).toBeUndefined()
  })
  test('where the engine has no road, a reader tab is clipped the button way and never photographed', async () => {
    captured = {
      status: 'error',
      code: 'unsupported_on_this_engine',
      message: 'capturing a page is not available on this engine yet',
    }
    expect(await call('capture_to_note', { tab: 'w1', as: 'clip' })).toMatchObject({
      result: { path: 'A page.md' },
    })
    expect(files.get('/s/Work/A page.md')).toContain('Words of the page.')
    for (const shape of ['screenshot', 'pdf']) {
      expect(await call('capture_to_note', { tab: 'w1', as: shape }), shape).toMatchObject({
        code: 'unsupported_on_this_engine',
      })
    }
    expect(saved()).toBeUndefined()
  })
  test('a reader page put away is clipped as its address, and not printed', async () => {
    captured = { status: 'error', code: 'no_such_tab', message: 'there is no tab w1' }
    await call('capture_to_note', { tab: 'w1', as: 'clip', note: 'Kept' })
    expect(files.get('/s/Work/Kept.md')).toContain('<https://docs.example/a>')
    expect(await call('capture_to_note', { tab: 'w1', as: 'pdf' })).toMatchObject({
      code: 'failed',
    })
  })
  test('a capture folder never leaves the space', async () => {
    readOnly.add('/s/Home')
    for (const folder of ['../Secret', '../Home', '..', '.hidden', '/s/Secret']) {
      expect(await call('capture_to_note', { tab: 'a1', as: 'clip', folder }), folder).toMatchObject({
        code: 'bad_arguments',
      })
    }
    expect([...files.keys()].some((one) => one.includes('A page'))).toBe(false)
    expect(capture()).toBeUndefined()
  })
  test('a capture folder is a folder inside the space', async () => {
    expect(await call('capture_to_note', { tab: 'a1', as: 'clip', folder: 'Clips/Web' })).toMatchObject({
      result: { path: 'Clips/Web/A page.md', created: true },
    })
    expect(files.get('/s/Work/Clips/Web/A page.md')).toContain('Words of the page.')
  })
  test('says which shapes there are', async () => {
    expect(await call('capture_to_note', { tab: 'w1', as: 'gif' })).toMatchObject({
      code: 'bad_arguments',
      message: 'as is one of clip, screenshot, pdf, link',
    })
  })
})
describe('the log into a note', () => {
  test('is this agent calls of the day, each with what it touched', async () => {
    log = [
      {
        at: Date.parse('2026-09-30T09:00:01Z'),
        agent: 'claude-code',
        verb: 'read_note',
        args: { path: 'Soup.md' },
        status: 'ok',
      },
      {
        at: Date.parse('2026-09-30T09:00:02Z'),
        agent: 'someone-else',
        verb: 'read_note',
        args: { path: 'Diary.md' },
        status: 'ok',
      },
      {
        at: Date.parse('2026-09-30T09:00:03Z'),
        agent: 'claude-code',
        verb: 'browser_open',
        args: { url: 'https://docs.example/' },
        status: 'error',
        code: 'site_denied',
      },
    ]
    await call('attach_agent_log', { note: 'Session', session: '2026-09-30' })
    expect(files.get('/s/Work/Session.md')).toBe(
      '## Claude Code, 2026-09-30\n\n- 09:00:01 `read_note` [[Soup]]\n- 09:00:03 `browser_open` <https://docs.example/> - error (site_denied)\n',
    )
  })
})
describe('what the crate asks', () => {
  test('the reader web tabs of every space, with their space and whether in front', async () => {
    const away = {
      id: 'w2',
      kind: 'web',
      path: '/s/Home/Bank.url',
      paneId: 'p3',
      shown: 'Bank',
      note: { live: { readerAt: null }, shared: null, home: 'home' },
    }
    tabs.push(away)
    try {
      expect(await answerTheCrate('agent.reader_tabs', {})).toEqual([
        {
          id: 'w1',
          title: 'Docs',
          url: 'https://docs.example/a',
          space: 'Work',
          front: false,
          on_screen: true,
        },
        {
          id: 'w2',
          title: 'Bank',
          url: 'https://docs.example/a',
          space: 'Home',
          front: false,
          on_screen: false,
        },
      ])
    } finally {
      tabs.pop()
    }
  })
  test('a reader web tab lent to an agent, with what its pane would have told its page', async () => {
    expect(await answerTheCrate('agent.lend', { tab: 'w1' })).toBeNull()
    expect(lending.lend).toHaveBeenCalledWith('w1', {
      url: 'https://docs.example/',
      space: 'work',
      path: '/s/Work/Docs.url',
      own: null,
    })
    lending.lend.mockClear()
    await answerTheCrate('agent.lend', { tab: 't1' })
    await answerTheCrate('agent.lend', { tab: 'gone' })
    expect(lending.lend).not.toHaveBeenCalled()
  })
  test('which store a space keeps a site in, and a page as the clipper words it', async () => {
    expect(await answerTheCrate('agent.store_for', { space: 'Home', url: 'https://a.example/' })).toEqual({
      space: 'Home',
      store: null,
    })
    expect(
      await answerTheCrate('agent.markdown', {
        html: '<h2>Title</h2><p>A <b>bold</b> word.</p>',
        url: 'x',
      }),
    ).toBe('## Title\n\nA **bold** word.')
  })
})
describe('an agent’s call, held to its tool’s schema before any verb runs', () => {
  test('an argument the tool does not take, or of another kind, is refused by its name', async () => {
    expect(await call('list_notes', { folders: 'Projects' })).toMatchObject({
      code: 'bad_arguments',
      message: 'list_notes takes no folders.',
    })
    expect(await call('list_notes', { limit: 'ten' })).toMatchObject({
      code: 'bad_arguments',
      message: 'list_notes takes limit as a whole number.',
    })
    expect(await call('search_notes', { query: 'plan', space: ['Work'] })).toMatchObject({
      message: 'search_notes takes space as words.',
    })
  })
  test('null where the schema takes no null is an argument not given', async () => {
    expect(await call('list_notes', { folder: null, kind: null })).toMatchObject({ status: 'ok' })
  })
  test('the reader’s own command line is not held to it, as its words come typed', async () => {
    expect(await call('list_notes', { limit: '2' }, READER)).toMatchObject({ status: 'ok' })
  })
})
describe('to-dos and bases', () => {
  const written = () => docs.writeNote.mock.calls.map((one) => String(one[2]))
  const onTodos = (verb: string, args: Record<string, unknown>) => call(verb, args, agent({ spaces: 'all' }))
  const TODAY = new Date('2026-12-12T12:00:00.000Z')
  let existing = new Set<string>()
  beforeEach(async () => {
    vi.setSystemTime(TODAY)
    files.set('/s/Home/Soup.md', '# Soup\n\n- [ ] Buy milk #shop\n')
    files.set('/s/Secret/Diary.md', '# Diary\n- [ ] Hidden 📅 2026-01-01\n')
    const { todos } = await import('../src/lib/tasks-model/src/api')
    existing = new Set(todos.todos.map((one) => one.id))
  })
  afterEach(async () => {
    vi.useRealTimers()
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const added = todos.todos.filter((todo) => !existing.has(todo.id))
    const removed = await Promise.allSettled(added.map((one) => todos.remove(one.id)))
    const failed = removed.find((one) => one.status === 'rejected')
    if (failed) throw failed.reason
  })
  test('a todo is listed, added and changed through the model, with no space', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    expect(await onTodos('add_task', { text: 'Call mum', space: 'Work' })).toMatchObject({
      code: 'bad_arguments',
      message: 'add_task takes no space.',
    })
    const added = await onTodos('add_task', { text: 'Call mum', deadline: '2026-10-06', priority: 3 })
    expect(added).toMatchObject({
      result: { title: 'Call mum', deadline: '2026-10-06', priority: 3, done: false },
    })
    const id = (added as { result: { id: string } }).result.id
    expect(Object.keys(todos.todo(id) ?? {})).not.toContain('space')
    expect(await onTodos('list_tasks', { space: 'Secret' })).toMatchObject({
      code: 'bad_arguments',
      message: 'list_tasks takes no space.',
    })
    const listed = await onTodos('list_tasks', {})
    expect(listed).toMatchObject({ result: { total: 1, todos: [{ id, title: 'Call mum' }] } })
    expect(JSON.stringify(listed)).not.toContain('space')
    expect(await onTodos('update_task', { id, done: true, labels: ['family'] })).toMatchObject({
      result: { done: true, labels: ['family'] },
    })
    expect(Object.keys(todos.todo(id) ?? {})).not.toContain('space')
    expect(await onTodos('update_task', { id: 'nothing', done: true })).toMatchObject({
      code: 'no_such_file',
    })
    expect(await onTodos('add_task', { text: '   ' })).toMatchObject({ code: 'bad_arguments' })
    expect(docs.writeNote).not.toHaveBeenCalled()
    await todos.remove(id)
  })
  test('labels added and taken off by name keep a label given since the agent read the todo', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const added = await onTodos('add_task', { text: 'Pack', labels: ['home'] })
    const id = (added as { result: { id: string } }).result.id
    await todos.update(id, (now) => ({ labels: [...now.labels, 'trip'] }))
    expect(await onTodos('update_task', { id, addLabels: ['  family '], removeLabels: [' home'] })).toMatchObject({
      result: { labels: ['trip', 'family'] },
    })
    await todos.remove(id)
  })
  test('labels sets the whole list, and labels named to add and take off apply to it, a label in both added', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const added = await onTodos('add_task', { text: 'Pack', labels: ['home', 'trip'] })
    const id = (added as { result: { id: string } }).result.id
    expect(await onTodos('update_task', { id, labels: ['only'] })).toMatchObject({ result: { labels: ['only'] } })
    expect(
      await onTodos('update_task', { id, labels: ['a', 'b'], addLabels: ['c', 'b'], removeLabels: ['b', 'a'] }),
    ).toMatchObject({ result: { labels: ['c', 'b'] } })
    await todos.remove(id)
  })
  test('a tick sent again with the date it was read on does not tick the next date', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const added = await onTodos('add_task', { text: 'Pay rent', deadline: '2026-11-15', repeat: 'every month' })
    const id = (added as { result: { id: string } }).result.id
    const tick = { id, done: true, occurrence: '2026-11-15' }
    expect(await onTodos('update_task', tick)).toMatchObject({ result: { deadline: '2026-12-15', done: false } })
    const again = await onTodos('update_task', tick)
    expect(again).toMatchObject({ code: 'rev_changed' })
    expect(JSON.stringify(again)).toContain(
      'the todo is on 2026-12-15 now, not on the date this tick was for; do not tick it again with the old date',
    )
    expect(await onTodos('update_task', { ...tick, occurrence: 'next week' })).toMatchObject({
      code: 'bad_arguments',
    })
    const rent = todos.todos.filter((one) => one.title === 'Pay rent')
    expect(rent.filter((one) => one.done).map((one) => one.deadline)).toEqual(['2026-11-15'])
    expect(todos.todo(id)?.deadline).toBe('2026-12-15')
    for (const one of rent) await todos.remove(one.id)
  })
  test('a tick of a repeating todo with no date, passed an empty occurrence as Do with AI asks, is taken', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const added = await onTodos('add_task', { text: 'Water the plants', repeat: 'every week' })
    const id = (added as { result: { id: string } }).result.id
    expect(await onTodos('update_task', { id, done: true, occurrence: '' })).toMatchObject({ result: { id } })
    expect(todos.todos.filter((one) => one.title === 'Water the plants' && one.done)).toHaveLength(1)
    for (const one of todos.todos.filter((todo) => todo.title === 'Water the plants')) await todos.remove(one.id)
  })
  test('null leaves a field as it was, but clears a day, a time and a repeat, as on the account', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const result = (answer: unknown) => (answer as { result: Record<string, unknown> }).result
    const full = {
      text: 'Pack',
      description: 'bags',
      labels: ['home'],
      start: '2099-11-10',
      startTime: '09:00',
      deadline: '2099-11-15',
      deadlineTime: '10:00',
      priority: 2,
      repeat: 'every month',
    }
    const id = (result(await onTodos('add_task', full)) as { id: string }).id
    const kept = { title: 'Pack', description: 'bags', labels: ['home'], priority: 2, done: false }
    const left = { title: null, description: null, labels: null, addLabels: null, removeLabels: null, done: null }
    expect(result(await onTodos('update_task', { id, ...left }))).toMatchObject({ ...kept, start: '2099-11-10' })
    expect(result(await onTodos('update_task', { id, title: null, text: 'Pack the bags' }))).toMatchObject({
      title: 'Pack the bags',
    })
    expect(result(await onTodos('update_task', { id, priority: null }))).toMatchObject({ priority: 2 })
    expect(result(await onTodos('update_task', { id, done: true, occurrence: null }))).toMatchObject({
      deadline: '2099-12-15',
      done: false,
    })
    const cleared = { start: null, deadline: null, repeat: null }
    const after = result(await onTodos('update_task', { id, ...cleared, startTime: null, deadlineTime: null }))
    expect(after).toMatchObject({ start: null, deadline: null })
    expect(after).not.toHaveProperty('repeat')
    expect(after).not.toHaveProperty('startTime')
    const listed = result(await onTodos('list_tasks', { label: null, done: null, limit: null })) as {
      todos: { title: string }[]
    }
    expect(listed.todos.map((one) => one.title)).toContain('Pack the bags')
    const dateless = (result(await onTodos('add_task', { text: 'Water', repeat: 'every week' })) as { id: string }).id
    expect(result(await onTodos('update_task', { id: dateless, done: true, occurrence: null }))).toMatchObject({
      id: dateless,
    })
    for (const one of todos.todos.filter((todo) => ['Pack the bags', 'Water'].includes(todo.title))) {
      await todos.remove(one.id)
    }
  })
  test('an agent kept to some spaces reaches no todo, one granted every space reaches them all', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const kept = await todos.add({ title: 'Hidden plan' })
    if (!kept.ok) throw new Error('not added')
    const before = todos.todos.length
    try {
      for (const [verb, args] of [
        ['list_tasks', { done: true }],
        ['add_task', { text: 'Sneak' }],
        ['update_task', { id: kept.value.id, done: true }],
      ] as const) {
        expect(await call(verb, args)).toMatchObject({
          code: 'not_granted',
          message: expect.stringContaining('every space') as string,
        })
      }
      expect(todos.todos.length).toBe(before)
      expect(todos.todo(kept.value.id)?.done).toBe(false)
      expect(JSON.stringify(await call('list_tasks', {}, READER))).toContain('Hidden plan')
      expect(JSON.stringify(await onTodos('list_tasks', {}))).toContain('Hidden plan')
    } finally {
      await todos.remove(kept.value.id)
    }
  })
  test('a change takes a day off when sent empty, and leaves done alone when sent null', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const added = await onTodos('add_task', { text: 'Pay rent', deadline: '2026-12-01' })
    const id = (added as { result: { id: string } }).result.id
    await onTodos('update_task', { id, done: true })
    expect(await onTodos('update_task', { id, deadline: '', done: null })).toMatchObject({
      result: { deadline: null, done: true },
    })
    await todos.remove(id)
  })
  test('a todo repeats by the rule it is given, a bad rule is refused, and done moves it on', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const had = new Set(todos.todos.map((one) => one.id))
    const added = await onTodos('add_task', {
      text: 'Pay rent',
      deadline: '2099-01-01',
      repeat: 'every month on the 1st',
    })
    const id = (added as { result: { id: string } }).result.id
    const listed = await onTodos('list_tasks', {})
    const before = todos.todos.length
    const refused = [
      await onTodos('add_task', { text: 'Water the fern', repeat: 'now and then' }),
      await onTodos('add_task', { text: 'Water the fern', repeat: 3 }),
      await onTodos('update_task', { id, repeat: 'now and then' }),
    ]
    const count = todos.todos.length
    const moved = await onTodos('update_task', { id, done: true })
    const cleared = await onTodos('update_task', { id, repeat: '' })
    for (const one of todos.todos.filter((one) => !had.has(one.id))) await todos.remove(one.id)
    expect(listed).toMatchObject({ result: { todos: [{ id, repeat: 'every month on the 1st' }] } })
    for (const one of refused) {
      expect(one).toMatchObject({ code: 'bad_arguments', message: expect.stringContaining('repeat') as string })
    }
    expect(count).toBe(before)
    expect(moved).toMatchObject({ result: { done: false, deadline: '2099-02-01', repeat: 'every month on the 1st' } })
    expect((cleared as { result: Record<string, unknown> }).result.repeat).toBeUndefined()
  })
  test('a description is kept as written, and taken off when sent empty', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const steps = await onTodos('add_task', { text: 'Steps', description: '  - one\n  - two' })
    const rent = await onTodos('add_task', { text: 'Pay rent', description: 'Ask about the lease' })
    const ids = [steps, rent].map((one) => (one as { result: { id: string } }).result.id)
    const cleared = (await onTodos('update_task', { id: ids[1], description: '' })) as {
      result: Record<string, unknown>
    }
    const kept = ids.map((id) => todos.todo(id)?.description)
    for (const id of ids) await todos.remove(id)
    expect({ kept, cleared: cleared.result.description }).toEqual({
      kept: ['  - one\n  - two', ''],
      cleared: undefined,
    })
  })
  test('a new todo starts not done, as the hosted server makes it, and done is no argument of add_task', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    expect(await onTodos('add_task', { text: 'Call mum', done: true })).toMatchObject({
      code: 'bad_arguments',
      message: 'add_task takes no done.',
    })
    const added = await call('add_task', { text: 'Call mum', done: true }, READER)
    const id = (added as { result: { id: string } }).result.id
    const made = todos.todo(id)
    await todos.remove(id)
    expect(added).toMatchObject({ result: { done: false } })
    expect({ done: made?.done, doneAt: made?.doneAt }).toEqual({ done: false, doneAt: null })
  })
  test('a priority sent as the words a terminal types is still a priority', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const typed = (verb: string, args: Record<string, unknown>) => call(verb, args, READER)
    expect(await onTodos('add_task', { text: 'Call mum', priority: '2' })).toMatchObject({
      code: 'bad_arguments',
      message: 'add_task takes priority as a whole number.',
    })
    const added = await typed('add_task', { text: 'Call mum', priority: '2' })
    const id = (added as { result: { id: string } }).result.id
    const changed = await typed('update_task', { id, priority: ' 3 ' })
    const refused = [
      await typed('update_task', { id, priority: '2.5' }),
      await typed('update_task', { id, priority: 'high' }),
      await typed('update_task', { id, priority: '' }),
    ]
    await todos.remove(id)
    expect(added).toMatchObject({ result: { priority: 2 } })
    expect(changed).toMatchObject({ result: { priority: 3 } })
    for (const one of refused) expect(one).toMatchObject({ code: 'bad_arguments' })
  })
  test('a limit sent as the words a terminal types is still a limit', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const made: unknown[] = []
    for (const text of ['Call mum', 'Buy leeks', 'Water the fern']) {
      made.push(await onTodos('add_task', { text }))
    }
    const listed = (await call('list_tasks', { limit: '2' }, READER)) as {
      result: { total: number; todos: unknown[] }
    }
    expect(listed.result.total).toBe(3)
    expect(listed.result.todos).toHaveLength(2)
    for (const one of made) await todos.remove((one as { result: { id: string } }).result.id)
  })
  test('every todo is listed, one that starts later and one done another day too', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const later = await todos.add({ title: 'Next week', start: '2099-01-01' })
    vi.setSystemTime(new Date('2026-11-10T10:00:00.000Z'))
    const finished = await todos.add({ title: 'Last week' })
    if (finished.ok) await todos.update(finished.value.id, { done: true })
    vi.setSystemTime(TODAY)
    const titles = async (args: Record<string, unknown>) =>
      ((await onTodos('list_tasks', args)) as { result: { todos: { title: string }[] } }).result.todos
        .map((one) => one.title)
        .sort()
    const listed = {
      open: await titles({}),
      withDone: await titles({ done: true }),
    }
    for (const one of [later, finished]) if (one.ok) await todos.remove(one.value.id)
    expect(listed).toEqual({
      open: ['Next week'],
      withDone: ['Last week', 'Next week'],
    })
  })
  test('calls at once on a note that is not there yet make it once, and the rest add to it', async () => {
    const { madeOrChanged } = await import('../src/lib/agent-host/src/notes')
    const place = { space: home, open: false } as Parameters<typeof madeOrChanged>[0]
    const did: string[] = []
    await Promise.all(
      ['Call mum', 'Buy leeks', 'Water the fern'].map((task) =>
        madeOrChanged(
          place,
          '.Inbox.md',
          async () => {
            did.push(`made ${task}`)
            await Promise.resolve()
            files.set('/s/Home/.Inbox.md', `- [ ] ${task}\n`)
          },
          async () => {
            did.push(`added ${task}`)
            await Promise.resolve()
          },
        ),
      ),
    )
    expect(did).toEqual(['made Call mum', 'added Buy leeks', 'added Water the fern'])
  })
  test('words added at once to a note that is not there yet are all in it', async () => {
    docs.editNote.mockClear()
    await Promise.all(
      ['One.', 'Two.', 'Three.'].map((content) => call('append_note', { space: 'Home', path: 'Day', content })),
    )
    const added = docs.editNote.mock.calls.map((one) => JSON.stringify((one as unknown[])[2]))
    const wrote = [files.get('/s/Home/Day.md') ?? '', ...added].join('\n')
    for (const one of ['One.', 'Two.', 'Three.']) expect(wrote).toContain(one)
    expect(added).toHaveLength(2)
  })
  test('two additions to one note while the reader types both answer before the endpoint gives up', async () => {
    const ENDPOINT_PATIENCE = 30_000
    const DELIVERY = 5000
    const { DocError } = await import('../src/lib/agent-docs/src/api')
    const { dueWithin } = await import('../src/lib/automation/src/due')
    await call('append_note', { space: 'Home', path: 'Soup', content: 'Zero.' })
    vi.useFakeTimers()
    try {
      const typing = (
        _agent: unknown,
        at: { path: string },
        _edits?: unknown,
        _ifRev?: string,
        deadline?: AbortSignal,
      ) =>
        new Promise((_done, refuse) => {
          const still = () => refuse(new DocError('reader_typing', at.path, 'the reader is still writing'))
          const patience = setTimeout(still, 20_000)
          deadline?.addEventListener('abort', () => {
            clearTimeout(patience)
            still()
          })
        })
      docs.editNote.mockImplementationOnce(typing).mockImplementationOnce(typing)
      const started = Date.now()
      const answers = ['One.', 'Two.'].map((content) => {
        const due = dueWithin(ENDPOINT_PATIENCE - DELIVERY)
        return runAgentVerb('append_note', { space: 'Home', path: 'Soup', content }, agent(), due.deadline).then(
          (said) => ({ said, after: Date.now() - started }),
        )
      })
      await vi.advanceTimersByTimeAsync(2 * ENDPOINT_PATIENCE)
      for (const one of await Promise.all(answers)) {
        expect(one.said).toMatchObject({ code: 'reader_typing' })
        expect(one.after).toBeLessThan(ENDPOINT_PATIENCE - DELIVERY)
      }
    } finally {
      vi.useRealTimers()
    }
  })
  test('a call whose deadline passed while it waited behind another on the note never runs', async () => {
    vi.useFakeTimers()
    try {
      const { madeOrChanged } = await import('../src/lib/agent-host/src/notes')
      const place = { space: home, open: false } as Parameters<typeof madeOrChanged>[0]
      const did: string[] = []
      const slow = madeOrChanged(
        place,
        'Soup.md',
        () => Promise.resolve(did.push('made')),
        () => new Promise((done) => setTimeout(() => done(did.push('slow')), 30_000)),
      )
      const due = new AbortController()
      setTimeout(() => due.abort(), 24_000)
      const started = Date.now()
      const queued = madeOrChanged(
        place,
        'Soup.md',
        () => Promise.resolve(did.push('made late')),
        () => Promise.resolve(did.push('changed late')),
        due.signal,
      ).then(
        () => ({ code: 'applied', after: Date.now() - started }),
        (error: unknown) => ({
          code: (error as { code?: string }).code,
          after: Date.now() - started,
        }),
      )
      await vi.advanceTimersByTimeAsync(40_000)
      await slow
      expect(await queued).toEqual({ code: 'timeout', after: 24_000 })
      expect(did).toEqual(['slow'])
    } finally {
      vi.useRealTimers()
    }
  })
  test('a row of a base at the top of the space with no folder filter is made at the top', async () => {
    files.set('/s/Home/Reading.base', 'filters: file.hasTag("book")\nviews:\n  - type: table\n    name: All\n')
    files.set('/s/Home/Top.base', 'filters: file.inFolder("/")\nviews:\n  - type: table\n    name: All\n')
    expect(await call('add_row', { space: 'Home', base: 'Reading.base', title: 'Emma' })).toMatchObject({
      result: { path: 'Emma.md', created: true },
    })
    expect(await call('add_row', { space: 'Home', base: 'Top.base', title: 'Dune' })).toMatchObject({
      result: { path: 'Dune.md', created: true },
    })
  })
  test('a base is refused while databases are off, and left as it was', async () => {
    const yaml = 'filters: file.inFolder("Books")\nviews:\n  - type: table\n    name: All\n'
    files.set('/s/Home/Books.base', yaml)
    hiddenKinds.hidden = []
    const off = {
      code: 'not_granted',
      message: expect.stringContaining('databases are turned off'),
    }
    expect(await call('query_base', { space: 'Home', path: 'Books.base' })).toMatchObject(off)
    expect(await call('add_row', { space: 'Home', base: 'Books.base', title: 'Emma' })).toMatchObject(off)
    expect(
      await call('edit_base', {
        space: 'Home',
        path: 'Books.base',
        ops: [{ op: 'add_view', type: 'cards', name: 'Wall' }],
      }),
    ).toMatchObject(off)
    expect(files.get('/s/Home/Books.base')).toBe(yaml)
    expect(files.has('/s/Home/Books/Emma.md')).toBe(false)
    expect(docs.writeNote).not.toHaveBeenCalled()
  })
  test('a base: queried, a row added where it looks, a view added', async () => {
    files.set(
      '/s/Home/Books.base',
      'filters: file.inFolder("Books")\nviews:\n  - type: table\n    name: All\n    order: [file.name]\n',
    )
    files.set('/s/Home/Books/Dune.md', '---\nstatus: reading\n---\n')
    expect(await call('query_base', { space: 'Home', path: 'Books.base' })).toMatchObject({
      result: { total: 1, groups: [{ rows: [{ path: 'Books/Dune.md', 'file.name': 'Dune.md' }] }] },
    })
    expect(
      await call('add_row', {
        space: 'Home',
        base: 'Books.base',
        title: 'Emma',
        properties: { status: 'to read' },
      }),
    ).toMatchObject({ result: { path: 'Books/Emma.md', created: true } })
    expect(files.get('/s/Home/Books/Emma.md')).toBe('---\nstatus: to read\n---\n')
    await call('edit_base', {
      space: 'Home',
      path: 'Books.base',
      ops: [{ op: 'add_view', name: 'Board', type: 'kanban' }],
    })
    expect(files.get('/s/Home/Books.base')).toContain('name: Board')
  })
  test('a row title is a plain name, never a hidden or empty file', async () => {
    files.set('/s/Home/Books.base', 'filters: file.inFolder("Books")\nviews:\n  - type: table\n    name: All\n')
    for (const title of ['.Emma', '../..', '.md']) {
      expect(await call('add_row', { space: 'Home', base: 'Books.base', title }), title).toMatchObject({
        code: 'bad_arguments',
      })
    }
    expect([...files.keys()].filter((one) => one.startsWith('/s/Home/Books/'))).toEqual([])
    expect(await call('add_row', { space: 'Home', base: 'Books.base', title: 'Shelf/Emma' })).toMatchObject({
      result: { path: 'Books/Shelf Emma.md', created: true },
    })
  })
  test('a row added from a template is filled, drops its own keys and takes the view’s template first', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 8, 5, 0))
    try {
      files.set(
        '/s/Home/Templates/Book.md',
        '---\nstatus: new\nrepeat: every day\n---\n# {{title}}\n\nAdded {{date}} at {{time}}\n',
      )
      files.set('/s/Home/Templates/Shelf.md', '# {{title}} on the shelf\n')
      files.set(
        '/s/Home/Books.base',
        [
          'filters: file.inFolder("Books")',
          'orden:',
          '  template: "[[Templates/Book]]"',
          'views:',
          '  - type: table',
          '    name: All',
          '  - type: cards',
          '    name: Shelf',
          '    orden:',
          '      template: "[[Templates/Shelf|shelf]]"',
          '',
        ].join('\n'),
      )
      expect(await call('add_row', { space: 'Home', base: 'Books.base', title: 'Emma' })).toMatchObject({
        result: { path: 'Books/Emma.md', created: true },
      })
      expect(files.get('/s/Home/Books/Emma.md')).toBe('---\nstatus: new\n---\nAdded 2026-10-08 at 05:00\n')
      expect(await call('add_row', { space: 'Home', base: 'Books.base', view: 'Shelf', title: 'Emma' })).toMatchObject({
        result: { path: 'Books/Emma 2.md', created: true },
      })
      expect(files.get('/s/Home/Books/Emma 2.md')).toBe('# Emma 2 on the shelf\n')
    } finally {
      vi.useRealTimers()
    }
  })
  test('a base at the top of a space takes a row at the top of the space', async () => {
    files.set('/s/Home/Tasks.base', 'filters: file.hasTag("todo")\nviews:\n  - type: table\n    name: All\n')
    expect(await call('add_row', { space: 'Home', base: 'Tasks.base', title: 'Call' })).toMatchObject({
      result: { path: 'Call.md', created: true },
    })
    expect(files.has('/s/Home/Call.md')).toBe(true)
  })
  test('edits asked at once all land, none written over another', async () => {
    files.set('/s/Home/Books.base', 'views:\n  - type: table\n    name: All\n')
    files.set('/s/Home/board.canvas', '{"nodes":[],"edges":[]}')
    await Promise.all([
      ...['Wall', 'Board', 'Shelf'].map((name) =>
        call('edit_base', {
          space: 'Home',
          path: 'Books.base',
          ops: [{ op: 'add_view', name, type: 'cards' }],
        }),
      ),
      ...['One', 'Two', 'Three'].map((text) =>
        call('edit_canvas', {
          space: 'Home',
          path: 'board.canvas',
          ops: [{ op: 'add_card', text }],
        }),
      ),
      ...['Soup.md', 'Recipes.md'].map((path) => call('bookmarks', { space: 'Home', op: 'add', path })),
    ])
    expect(marks['/s/Home']?.map((one) => one.path).sort()).toEqual(['Recipes.md', 'Soup.md'])
    for (const name of ['All', 'Wall', 'Board', 'Shelf']) {
      expect(files.get('/s/Home/Books.base')).toContain(`name: ${name}`)
    }
    for (const text of ['One', 'Two', 'Three']) {
      expect(files.get('/s/Home/board.canvas')).toContain(text)
    }
  })
  test('a canvas an agent edits keeps the version before it, naming no agent', async () => {
    files.set('/s/Home/board.canvas', '{"nodes":[],"edges":[]}')
    asked.length = 0
    await call('edit_canvas', { space: 'Home', path: 'board.canvas', ops: [{ op: 'add_card', text: 'Hi' }] })
    const kept = asked.filter((one) => one.command === 'snapshot_note')
    expect(kept.map((one) => one.args)).toEqual([{ path: '/s/Home/board.canvas', content: '{"nodes":[],"edges":[]}' }])
  })
  test('properties on several notes', async () => {
    expect(
      await call('edit_rows', {
        space: 'Home',
        paths: ['Soup.md', 'Recipes'],
        properties: { done: true },
      }),
    ).toMatchObject({ result: { changed: ['Soup.md', 'Recipes.md'] } })
    expect(written()[0]).toBe('---\ndone: true\n---\n# Soup\n\n- [ ] Buy milk #shop\n')
  })
  test('properties stop being set once the reader presses the stop', async () => {
    docs.writeNote.mockImplementationOnce((_agent: unknown, at: { path: string }) => {
      for (const on of heard) on({ kind: 'paused', agent: 'claude-code' })
      return Promise.resolve({ path: at.path, rev: 'r2', edits: 1, lines: [0] })
    })
    docs.writeNote.mockClear()
    expect(
      await call('edit_rows', {
        space: 'Home',
        paths: ['Soup.md', 'Recipes'],
        properties: { done: true },
      }),
    ).toMatchObject({
      status: 'error',
      code: 'stopped',
      message: expect.stringContaining('changed Soup.md') as string,
    })
    expect(docs.writeNote).toHaveBeenCalledTimes(1)
  })
  test('the stop ends a command run_terminal started, its shell killed at once', async () => {
    shell.hangs = true
    const going = call('run_terminal', { command: 'git status', timeout_ms: 600_000 })
    await vi.waitFor(() => expect(asked.some((one) => one.command === 'pty_write')).toBe(true))
    for (const on of heard) on({ kind: 'stopped', agent: null })
    expect(await going).toMatchObject({ status: 'error', code: 'stopped' })
    expect(asked.filter((one) => one.command === 'pty_kill')).toHaveLength(1)
  })
  test('an agent that may only read cannot add one', async () => {
    const { dispatch } = await import('../src/lib/automation/src/verbs')
    const reader = agent({ scopes: ['notes.read'], spaces: 'all' })
    expect(await dispatch('add_task', { text: 'x' }, [], 'here', reader)).toMatchObject({
      status: 'error',
      code: 'not_granted',
    })
    expect(await dispatch('list_tasks', {}, [], 'here', reader)).toMatchObject({ status: 'ok' })
  })
})
describe('a space shared to be read', () => {
  const before = () => new Map(files)
  const writes = () => asked.filter((one) => ['write_note', 'save_asset', 'snapshot_note'].includes(one.command))
  beforeEach(() => readOnly.add('/s/Home'))
  test('edit_base refuses, and the base keeps its views', async () => {
    files.set('/s/Home/Books.base', 'views:\n  - type: table\n    name: All\n')
    const was = before()
    expect(
      await call('edit_base', {
        space: 'Home',
        path: 'Books.base',
        ops: [{ op: 'add_view', name: 'Board', type: 'kanban' }],
      }),
    ).toMatchObject({ code: 'read_only' })
    expect(files).toEqual(was)
    expect(writes()).toEqual([])
  })
  test('add_row refuses, and no row note is made', async () => {
    files.set('/s/Home/Books.base', 'filters: file.inFolder("Books")\nviews:\n  - type: table\n    name: All\n')
    const was = before()
    expect(await call('add_row', { space: 'Home', base: 'Books.base', title: 'Emma' })).toMatchObject({
      code: 'read_only',
    })
    expect(files).toEqual(was)
    expect(writes()).toEqual([])
  })
  test('capture_to_note refuses before the picture is kept, new note or old', async () => {
    reads({ html: undefined, png: btoa('PNG bytes') })
    const was = before()
    expect(await call('capture_to_note', { space: 'Home', tab: 'a1', as: 'screenshot' })).toMatchObject({
      code: 'read_only',
    })
    expect(await call('capture_to_note', { space: 'Home', tab: 'a1', as: 'clip', note: 'Soup' })).toMatchObject({
      code: 'read_only',
    })
    expect(files).toEqual(was)
    expect(writes()).toEqual([])
    expect(docs.editNote).not.toHaveBeenCalled()
  })
  test('attach_agent_log refuses, new note or old', async () => {
    log = [
      {
        at: Date.parse('2026-09-30T09:00:01Z'),
        agent: 'claude-code',
        verb: 'read_note',
        args: { path: 'Soup.md' },
        status: 'ok',
      },
    ]
    const was = before()
    for (const note of ['Session', 'Soup']) {
      expect(await call('attach_agent_log', { space: 'Home', note, session: '2026-09-30' }), note).toMatchObject({
        code: 'read_only',
      })
    }
    expect(files).toEqual(was)
    expect(writes()).toEqual([])
    expect(docs.editNote).not.toHaveBeenCalled()
  })
  test('restore_version refuses, closed note or open', async () => {
    readOnly.add('/s/Work')
    const was = before()
    for (const [space, path] of [
      ['Home', 'Soup'],
      ['Work', 'Plan'],
    ]) {
      expect(await call('restore_version', { space, path, version: 'device:1000' }), path).toMatchObject({
        code: 'read_only',
      })
    }
    expect(files).toEqual(was)
    expect(writes()).toEqual([])
    expect(docs.writeNote).not.toHaveBeenCalled()
  })
})
describe('a tab and a space named together', () => {
  const verbs: [string, Record<string, unknown>][] = [
    ['read_note', {}],
    ['write_note', { content: '# Over\n' }],
    ['edit_note', { edits: [{ at: { end: true }, insert_after: 'x' }] }],
    ['append_note', { content: 'x' }],
    ['set_property', { key: 'status', value: 'done' }],
    ['set_task', { at: { task: 'Buy milk' }, done: true }],
  ]
  test.each(verbs)('%s refuses a space that is not the tab’s own', async (verb, args) => {
    files.set('/s/Home/Plan.md', '# Home plan, kept\n')
    expect(await call(verb, { ...args, space: 'Home', tab: 't1' })).toMatchObject({
      code: 'bad_arguments',
    })
    expect(files.get('/s/Home/Plan.md')).toBe('# Home plan, kept\n')
    expect(files.get('/s/Work/Plan.md')).toBe('# Plan\n')
    for (const verb of [docs.readNote, docs.writeNote, docs.editNote]) {
      expect(verb).not.toHaveBeenCalled()
    }
  })
  test('the tab’s own space, named, is the tab’s note', async () => {
    await call('write_note', { space: 'Work', tab: 't1', content: '# Over\n' })
    expect(docs.writeNote.mock.calls.at(-1)?.[1]).toEqual({ path: 'Plan.md', space: 'work' })
    expect(files.has('/s/Home/Plan.md')).toBe(false)
  })
})
describe('a note an agent names with a dot in it', () => {
  test('a capture into a name with digits after a dot makes that name a markdown note', async () => {
    expect(await call('capture_to_note', { tab: 'a1', as: 'clip', note: 'Meeting 10.27' })).toMatchObject({
      result: { path: 'Meeting 10.27.md', created: true },
    })
    expect(files.get('/s/Work/Meeting 10.27.md')).toContain('Words of the page.')
    expect(files.has('/s/Work/Meeting 10.27')).toBe(false)
  })
  test('a capture into a canvas is refused before any picture is kept', async () => {
    reads({ html: undefined, png: btoa('PNG bytes') })
    expect(await call('capture_to_note', { tab: 'a1', as: 'screenshot', note: 'Board.canvas' })).toMatchObject({
      code: 'bad_arguments',
    })
    expect(files.has('/s/Work/Board.canvas')).toBe(false)
    expect(asked.some((one) => one.command === 'save_asset')).toBe(false)
  })
  test('the log of a session goes into a note, never a canvas', async () => {
    expect(await call('attach_agent_log', { note: 'Board.canvas', session: '2026-09-30' })).toMatchObject({
      code: 'bad_arguments',
    })
    expect(files.has('/s/Work/Board.canvas')).toBe(false)
  })
  test('the note verbs read the same name as the capture does', async () => {
    expect(await call('create_note', { path: 'Reading 2026.10', content: '# R\n' })).toMatchObject({
      result: { path: 'Reading 2026.10.md', created: true },
    })
    expect(await call('read_note', { path: 'Reading 2026.10' })).toMatchObject({
      result: { path: 'Reading 2026.10.md' },
    })
  })
})
describe('a panel thread works in its own space', () => {
  const fromHome = () =>
    callerOf(
      {
        id: 'orden-anthropic',
        name: 'Claude',
        scopes: EVERY,
        spaces: 'all',
        mode: 'unsupervised',
        built_in: true,
      },
      'thread-home',
    )
  beforeEach(() => {
    answerThreadSpaces((thread) => (thread === 'thread-home' ? 'home' : null))
  })
  test('a note named without a space is the thread’s space’s', async () => {
    files.set('/s/Work/Soup.md', '# Work soup\n')
    expect(await call('read_note', { path: 'Soup' }, fromHome())).toMatchObject({
      result: { space: 'home', text: expect.stringContaining('- [ ] Buy milk') },
    })
    await call('write_note', { path: 'Broth', content: 'A good stock.\n' }, fromHome())
    expect(files.get('/s/Home/Broth.md')).toBe('A good stock.\n')
    expect(files.has('/s/Work/Broth.md')).toBe(false)
    expect(await call('create_note', { path: 'Fresh' }, fromHome())).toMatchObject({
      result: { path: 'Fresh.md', created: true, space: 'home' },
    })
  })
  test('a todo added from a thread has no space, and an agent kept to that space adds none', async () => {
    const { todos } = await import('../src/lib/tasks-model/src/api')
    const homeOnly = callerOf(
      {
        id: 'orden-x',
        name: 'X',
        scopes: EVERY,
        spaces: ['Home'],
        mode: 'unsupervised',
        built_in: true,
      },
      'thread-home',
    )
    const answers = [
      await call('add_task', { text: 'Buy bread' }, fromHome()),
      await call('add_task', { text: 'Buy eggs' }, homeOnly),
    ]
    const id = (answers[0] as { result?: { id: string } }).result?.id
    const keys = Object.keys((id ? todos.todo(id) : null) ?? {})
    if (id) await todos.remove(id)
    expect(answers).toMatchObject([{ result: { title: 'Buy bread' } }, { code: 'not_granted' }])
    expect(keys).not.toContain('space')
  })
  test('a space it names still wins', async () => {
    await call('write_note', { space: 'Work', path: 'Broth', content: 'A good stock.\n' }, fromHome())
    expect(files.get('/s/Work/Broth.md')).toBe('A good stock.\n')
  })
  test('a tab in front is still the tab’s own note', async () => {
    await call('write_note', { tab: 't1', content: '# Over\n' }, fromHome())
    expect(docs.writeNote.mock.calls.at(-1)?.[1]).toEqual({ path: 'Plan.md', space: 'work' })
  })
  test('a thread nobody knows, or no thread, is the space in front', async () => {
    await call('write_note', { path: 'Broth', content: 'A good stock.\n' })
    expect(files.get('/s/Work/Broth.md')).toBe('A good stock.\n')
  })
  describe('a tab of the space in front, named by its id', () => {
    const away = [
      { ...tabs[0], id: 'c9', kind: 'canvas', path: '/s/Work/board.canvas', shown: 'board' },
      { ...tabs[0], id: 'p9', kind: 'pdf', path: '/s/Work/paper.pdf', shown: 'paper' },
    ] as (typeof tabs)[number][]
    beforeEach(() => {
      tabs.push(...away)
      files.set('/s/Work/board.canvas', '{"nodes":[],"edges":[]}')
      return () => void tabs.splice(tabs.length - away.length, away.length)
    })
    test('a canvas is read and edited in the tab’s space', async () => {
      expect(await call('read_canvas', { tab: 'c9' }, fromHome())).toMatchObject({ ok: true })
      await call('edit_canvas', { tab: 'c9', ops: [{ op: 'add_card', text: 'Hi' }] }, fromHome())
      expect(files.get('/s/Work/board.canvas')).toContain('Hi')
      expect(files.get('/s/Home/board.canvas')).not.toContain('Hi')
    })
    test('a PDF is read from the tab’s space', async () => {
      files.set('/s/Work/paper.pdf', '%PDF')
      openDocument.mockClear()
      await call('read_pdf', { tab: 'p9' }, fromHome())
      expect(openDocument).toHaveBeenCalledWith('/s/Work/paper.pdf')
    })
    test('a file tab renamed is the tab’s file renamed', async () => {
      expect(await call('workspace_tabs', { op: 'rename', tab: 't1', name: 'Roadmap' }, fromHome())).toMatchObject({
        result: { from: 'Plan.md', to: 'Roadmap.md', space: 'work' },
      })
      expect(workspace.rename).toHaveBeenCalledWith('/s/Work/Plan.md', 'Roadmap.md')
    })
  })
  test('the context says the thread’s space, and the space each tab is in', async () => {
    expect(await call('get_context', {}, fromHome())).toMatchObject({
      result: {
        space: 'Home',
        selected: { id: 't1', path: 'Plan.md', space: 'Work' },
        tabs: [{ id: 't1', space: 'Work' }, { id: 't2', space: 'Work' }, { id: 'w1' }],
      },
    })
    const reader = (await call('get_context', {})) as { result: { selected: object } }
    expect(reader.result.selected).not.toHaveProperty('space')
  })
  test('the context of a grant that reaches the thread’s space alone names it, and no tab', async () => {
    const onlyHome = callerOf(
      {
        id: 'orden-x',
        name: 'X',
        scopes: EVERY,
        spaces: ['Home'],
        mode: 'unsupervised',
        built_in: true,
      },
      'thread-home',
    )
    expect(await call('get_context', {}, onlyHome)).toMatchObject({
      result: { space: 'Home', selected: null, tabs: [] },
    })
  })
  test('a page captured goes to the thread’s space, and the answer says so', async () => {
    const answered = await call('capture_to_note', { tab: 'w1', as: 'clip', note: 'Kept' }, fromHome())
    expect(answered).toMatchObject({ result: { path: 'Kept.md', space: 'home' } })
    expect(files.has('/s/Home/Kept.md')).toBe(true)
  })
  test('a thread whose space is gone from this device is refused, not sent to the front', async () => {
    answerThreadSpaces(() => 'left-long-ago')
    expect(await call('write_note', { path: 'Broth', content: 'x' }, fromHome())).toMatchObject({
      code: 'no_such_space',
    })
    expect(files.has('/s/Work/Broth.md')).toBe(false)
  })
  test('a thread whose space the grant does not reach is refused, not sent to the front', async () => {
    answerThreadSpaces(() => 'secret')
    expect(
      await call(
        'write_note',
        { path: 'Broth', content: 'x' },
        callerOf(
          {
            id: 'orden-x',
            name: 'X',
            scopes: EVERY,
            spaces: ['Work'],
            mode: 'unsupervised',
            built_in: true,
          },
          'thread-home',
        ),
      ),
    ).toMatchObject({ code: 'no_such_space' })
    expect(files.has('/s/Work/Broth.md')).toBe(false)
  })
})
describe('run_agent from a narrower grant', () => {
  const FULL = [
    'context',
    'notes.read',
    'notes.write',
    'chats.read',
    'chats.write',
    'tree',
    'workspace',
    'workspace.focus',
    'browser',
    'browser.reader',
    'browser.network',
    'terminal',
    'agents',
  ]
  test.each([
    ['a space list', { spaces: ['Work'], scopes: FULL }],
    ['no terminal', { spaces: 'all', scopes: FULL.filter((one) => one !== 'terminal') }],
    ['a denied site', { spaces: 'all', scopes: FULL, sites: { 'x.example': 'deny' } }],
  ])('%s is refused', async (_, narrowed) => {
    for (const [verb, args] of [
      ['run_agent', { prompt: 'read secret.md in Secret' }],
      ['agent_result', { agent: 'h1' }],
    ] as const) {
      expect(await call(verb, args, agent(narrowed)), verb).toMatchObject({ code: 'not_granted' })
    }
  })
  test('a thread and a helper are a built-in grant’s by its mark, never its name', async () => {
    const named = { id: 'orden-foo', name: 'x', scopes: FULL, spaces: ['Work'], mode: 'confirm' }
    expect(callerOf(named, 'thread-1')).not.toHaveProperty('thread')
    expect(await call('run_agent', { prompt: 'x' }, callerOf(named))).toMatchObject({
      code: 'not_granted',
    })
    const outside = callerOf(
      { id: 'claude-code', name: 'Claude Code', scopes: FULL, spaces: 'all', mode: 'unsupervised' },
      'thread-1',
    )
    expect(outside).not.toHaveProperty('thread')
    const panel = callerOf(
      {
        id: 'orden-anthropic',
        name: 'Claude',
        scopes: FULL,
        spaces: 'all',
        mode: 'autonomous',
        built_in: true,
      },
      'thread-1',
    )
    expect(panel).toHaveProperty('thread', 'thread-1')
  })
})
describe('a note the reader protected', () => {
  test('is no row of a base, no template of one, and no folder a row is made in', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    const books = 'filters: file.inFolder("Books")\nviews:\n  - type: table\n    name: All\n'
    files.set('/s/Home/Books.base', books)
    files.set('/s/Home/Shelf.base', `${books}orden:\n  template: '[[Books/Dune]]'\n`)
    files.set('/s/Home/Books/Dune.md', '---\nstatus: reading\n---\nthe secret words\n')
    files.set('/s/Home/Books/Emma.md', '---\nstatus: reading\n---\n')
    protection.set('/s/Home', '/s/Home/Books/Dune.md', 'password')
    try {
      const answer = await call('query_base', { space: 'Home', path: 'Books.base' })
      expect(answer).toMatchObject({
        result: { total: 1, groups: [{ rows: [{ path: 'Books/Emma.md' }] }] },
      })
      expect(JSON.stringify(answer)).not.toContain('Dune')
      expect(await call('add_row', { space: 'Home', base: 'Shelf.base', title: 'Copy' })).toMatchObject({
        code: 'protected',
      })
      protection.set('/s/Home', '/s/Home/Books', 'password')
      expect(await call('add_row', { space: 'Home', base: 'Books.base', title: 'Inside' })).toMatchObject({
        code: 'protected',
      })
      expect(await call('query_base', { space: 'Home', path: 'Books.base' })).toMatchObject({
        result: { total: 0 },
      })
      expect(docs.writeNote).not.toHaveBeenCalled()
    } finally {
      protection.set('/s/Home', '/s/Home/Books/Dune.md', null)
      protection.set('/s/Home', '/s/Home/Books', null)
    }
  })
  test('lends no line of its own as a backlink, in this space or another', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    files.set('/s/Home/Soup.md', '# Soup\n')
    files.set('/s/Home/Recipes.md', '# Recipes\n\nSee [[Soup]] tonight.\n')
    expect(await call('list_backlinks', { space: 'Home', path: 'Soup' })).toMatchObject({
      result: [{ path: 'Recipes.md' }],
    })
    protection.set('/s/Home', '/s/Home/Recipes.md', 'password')
    try {
      expect(await call('list_backlinks', { space: 'Home', path: 'Soup' })).toMatchObject({
        result: [],
      })
    } finally {
      protection.set('/s/Home', '/s/Home/Recipes.md', null)
    }
  })
  test('is never moved out from under its lock, nor trashed, by an agent that may not read it', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    const { unlocks } = await import('../src/lib/protect/src/unlocked.svelte')
    const unfollow = workspace.fileOps.follow(keeping(protection))
    files.set('/s/Home/Books/Dune.md', 'the secret words\n')
    protection.set('/s/Home', '/s/Home/Books', 'password')
    protection.set('/s/Home', '/s/Home/Soup.md', 'password')
    files.set('/s/Home/Shelf/Emma.md', 'more secret words\n')
    protection.set('/s/Home', '/s/Home/Shelf/Emma.md', 'password')
    try {
      const answers = [
        await call('move_file', { space: 'Home', path: 'Books/Dune', to: 'Dune' }),
        await call('move_file', { space: 'Home', path: 'Soup', to: 'Broth' }),
        await call('trash_file', { space: 'Home', path: 'Soup' }),
        await call('trash_file', { space: 'Home', path: 'Books/Dune' }),
        await call('trash_file', { space: 'Home', path: 'Books' }),
        await call('trash_file', { space: 'Home', path: 'Shelf' }),
      ]
      expect(answers.map((one) => (one as { code?: string }).code)).toEqual(Array(6).fill('protected'))
      expect(JSON.stringify(await call('read_note', { space: 'Home', path: 'Dune' }))).not.toContain('secret')
      expect(workspace.remove).not.toHaveBeenCalled()
      expect(files.get('/s/Home/Books/Dune.md')).toBe('the secret words\n')
      expect(files.has('/s/Home/Broth.md')).toBe(false)
      const locks = protection.covering('/s/Home/Soup.md')
      unlocks.unlock(locks)
      unlocks.letAgents(locks, true)
      expect(await call('trash_file', { space: 'Home', path: 'Soup' })).toMatchObject({
        result: { trashed: true },
      })
    } finally {
      unfollow()
      protection.set('/s/Home', '/s/Home/Books', null)
      protection.set('/s/Home', '/s/Home/Soup.md', null)
      protection.set('/s/Home', '/s/Home/Shelf/Emma.md', null)
      unlocks.lockAll()
    }
  })
  test('is not moved out of its lock or trashed by an agent, nor a folder holding it', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    files.set('/s/Home/Books/Dune.md', 'the secret words\n')
    files.set('/s/Home/Shelf/Emma.md', 'the other words\n')
    protection.set('/s/Home', '/s/Home/Books', 'password')
    protection.set('/s/Home', '/s/Home/Shelf/Emma.md', 'password')
    protection.set('/s/Home', '/s/Home/Soup.md', 'password')
    try {
      for (const [verb, args] of [
        ['move_file', { space: 'Home', path: 'Books/Dune.md', to: 'Dune.md' }],
        ['move_file', { space: 'Home', path: 'Soup.md', to: 'Food/Soup.md' }],
        ['trash_file', { space: 'Home', path: 'Soup' }],
        ['trash_file', { space: 'Home', path: 'Books/Dune.md' }],
        ['trash_file', { space: 'Home', path: 'Shelf' }],
      ] as const) {
        expect(await call(verb, args)).toMatchObject({ code: 'protected' })
      }
      expect(files.has('/s/Home/Books/Dune.md')).toBe(true)
      expect(files.has('/s/Home/Soup.md')).toBe(true)
      expect(workspace.remove).not.toHaveBeenCalled()
    } finally {
      protection.set('/s/Home', '/s/Home/Books', null)
      protection.set('/s/Home', '/s/Home/Shelf/Emma.md', null)
      protection.set('/s/Home', '/s/Home/Soup.md', null)
    }
  })
  test('is not exported by an agent to a path it can read, nor the space holding it', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    answer = { status: 'ok', result: { path: '/home/me/out.pdf' } }
    const { unlocks } = await import('../src/lib/protect/src/unlocked.svelte')
    const front = tabs[0]?.path ?? ''
    protection.set('/s/Work', front, 'password')
    unlocks.unlock(protection.covering(front))
    try {
      expect(
        await call('run_command', { id: 'export-pdf', path: '~/out.pdf' }, agent({ spaces: 'all' })),
      ).toMatchObject({
        code: 'protected',
      })
      expect(ran.some((one) => one.startsWith('export-pdf'))).toBe(false)
    } finally {
      protection.set('/s/Work', front, null)
      unlocks.lockAll()
    }
  })
  test('is refused to an agent until it is unlocked and agents are let read it', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    const { unlocks } = await import('../src/lib/protect/src/unlocked.svelte')
    protection.set('/s/Home', '/s/Home/Soup.md', 'password')
    try {
      expect(await call('read_note', { space: 'Home', path: 'Soup' })).toMatchObject({
        code: 'protected',
      })
      const locks = protection.covering('/s/Home/Soup.md')
      unlocks.unlock(locks)
      expect(await call('read_note', { space: 'Home', path: 'Soup' })).toMatchObject({
        code: 'protected',
      })
      unlocks.letAgents(locks, true)
      expect(await call('read_note', { space: 'Home', path: 'Soup' })).not.toHaveProperty('error')
    } finally {
      protection.set('/s/Home', '/s/Home/Soup.md', null)
      unlocks.lockAll()
    }
  })
})
describe('a command on the protected note in front', () => {
  test('is refused to an agent the reader did not let read that note', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    const { unlocks } = await import('../src/lib/protect/src/unlocked.svelte')
    protection.set('/s/Work', '/s/Work/Plan.md', 'password')
    unlocks.unlock(protection.covering('/s/Work/Plan.md'))
    ran.length = 0
    try {
      expect(await call('read_note', { space: 'Work', path: 'Plan.md' })).toMatchObject({
        code: 'protected',
      })
      answer = { status: 'ok', result: { path: '/home/me/out.pdf' } }
      for (const command of [
        { id: 'export-pdf', path: '~/out.pdf' },
        { id: 'reformat' },
        { id: 'edit.delete-line' },
        { id: 'undo-file' },
      ]) {
        expect(
          await call(
            'run_command',
            command,
            agent(command.id === 'reformat' || command.id === 'edit.delete-line' ? {} : { spaces: 'all' }),
          ),
          command.id,
        ).toMatchObject({
          code: 'protected',
        })
      }
      expect(await call('run_command', { id: 'graph' }, READER)).toMatchObject({ status: 'ok' })
      expect(ran).toEqual(['graph'])
    } finally {
      protection.set('/s/Work', '/s/Work/Plan.md', null)
      unlocks.lockAll()
    }
  })
})
describe('a command that reaches past the note in front', () => {
  test('is refused while any note in the space is kept from agents', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    const { unlocks } = await import('../src/lib/protect/src/unlocked.svelte')
    protection.set('/s/Work', '/s/Work/Secret', 'password')
    ran.length = 0
    try {
      answer = { status: 'ok', result: { path: '/home/me/out.pdf' } }
      for (const command of [{ id: 'export-pdf', path: '~/out.pdf' }, { id: 'undo-file' }]) {
        expect(
          await call(
            'run_command',
            command,
            agent(command.id === 'reformat' || command.id === 'edit.delete-line' ? {} : { spaces: 'all' }),
          ),
          command.id,
        ).toMatchObject({
          code: 'protected',
        })
      }
      expect(await call('run_command', { id: 'reformat' })).toMatchObject({ status: 'ok' })
      expect(ran).toEqual(['reformat'])
      unlocks.unlock(protection.covering('/s/Work/Secret/Diary.md'))
      unlocks.letAgents(protection.covering('/s/Work/Secret/Diary.md'), true)
      const everywhere = agent({ spaces: 'all' })
      expect(await call('run_command', { id: 'undo-file' }, everywhere)).toMatchObject({
        status: 'ok',
      })
    } finally {
      protection.set('/s/Work', '/s/Work/Secret', null)
      unlocks.lockAll()
    }
  })
})
describe('undoing the last file action', () => {
  test('is refused while any space, not only the active one, keeps notes from agents', async () => {
    const { protection } = await import('../src/lib/protect/src/protection.svelte')
    protection.set('/s/Home', '/s/Home/Private', 'password')
    ran.length = 0
    try {
      expect(await call('run_command', { id: 'undo-file' }, agent({ spaces: 'all' }))).toMatchObject({
        code: 'protected',
      })
      answer = { status: 'ok', result: { path: '/home/me/out.pdf' } }
      expect(await call('run_command', { id: 'reformat' })).toMatchObject({ status: 'ok' })
      expect(ran).toEqual(['reformat'])
    } finally {
      protection.set('/s/Home', '/s/Home/Private', null)
    }
  })
})
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
function picture(path: string, bytes = PNG) {
  files.set(path, '')
  pictures.bytes.set(path, bytes)
}
const KEPT = /https:\/\/orden\.so\/i\/[0-9a-f]{64}\.png/
describe('a picture an agent writes into a note (lxorb/orden-issues#1872)', () => {
  test('from its own working folder, linked as assets/…, is uploaded and linked by its address', async () => {
    pictures.work.set('assets/fig1.png', PNG)
    const answered = await call('write_note', {
      path: 'Analysis II/Grundlagen6',
      content: '# Grundlagen 6\n\n![Plot](assets/fig1.png)\n',
    })
    expect(answered).toMatchObject({ status: 'ok' })
    const written = files.get('/s/Work/Analysis II/Grundlagen6.md') ?? ''
    expect(written).toMatch(new RegExp(`!\\[Plot\\]\\(${KEPT.source}\\)`))
    expect(written).not.toContain('assets/fig1.png')
    expect(pictures.kept).toMatchObject([{ type: 'image/png', note: '/s/Work/Analysis II/Grundlagen6.md' }])
  })
  test('kept in the space is uploaded the way a paste is, and the file stays', async () => {
    picture('/s/Work/assets/plot.png')
    const answered = await call('append_note', {
      path: 'Plan',
      content: '![](../Work/assets/plot.png) and ![[plot.png]]',
    })
    expect(answered).toMatchObject({ status: 'ok' })
    const sent = JSON.stringify(docs.editNote.mock.calls.at(-1)?.[2])
    expect(sent).toMatch(KEPT)
    expect(sent).not.toContain('plot.png')
    expect(files.has('/s/Work/assets/plot.png')).toBe(true)
  })
  test('that is a link in the space into another space is not carried, and the write is refused', async () => {
    picture('/s/Work/assets/leak.png')
    picture('/s/Home/private.png')
    realOf.set('/s/Work/assets/leak.png', '/s/Home/private.png')
    try {
      const answered = await call('append_note', { path: 'Plan', content: '![](assets/leak.png)' })
      expect(answered).toMatchObject({ status: 'error', code: 'not_found' })
    } finally {
      realOf.clear()
    }
  })
  test('that Orden cannot find refuses the write, names the picture and says how to add it', async () => {
    const answered = await call('write_note', { path: 'Lost', content: '![](assets/nowhere.png)\n' })
    expect(answered).toMatchObject({ status: 'error', code: 'not_found' })
    expect(JSON.stringify(answered)).toContain('assets/nowhere.png')
    expect(JSON.stringify(answered)).toContain('working folder')
    expect(files.has('/s/Work/Lost.md')).toBe(false)
    const edited = await call('edit_note', {
      path: 'Plan',
      edits: [{ at: { end: true }, insert_after: '![](plots/gone.png)' }],
    })
    expect(edited).toMatchObject({ status: 'error', code: 'not_found' })
    expect(docs.editNote).not.toHaveBeenCalled()
  })
  test('in an edit is carried in the edit itself', async () => {
    pictures.work.set('chart.png', PNG)
    const answered = await call('edit_note', {
      path: 'Plan',
      edits: [{ at: { end: true }, insert_after: 'Here:\n\n<img src="chart.png" alt="Chart">' }],
    })
    expect(answered).toMatchObject({ status: 'ok' })
    const edits = docs.editNote.mock.calls.at(-1)?.[2] as { insert_after: string }[]
    expect(edits[0]?.insert_after).toMatch(new RegExp(`<img src="${KEPT.source}" alt="Chart">`))
  })
  test('as a data: address is uploaded and not kept in the note as text', async () => {
    const answered = await call('create_note', {
      path: 'Inline',
      content: `![x](data:image/png;base64,${base64(PNG)})\n`,
    })
    expect(answered).toMatchObject({ status: 'ok' })
    expect(files.get('/s/Work/Inline.md')).toMatch(KEPT)
    expect(files.get('/s/Work/Inline.md')).not.toContain('data:')
  })
  test('the note already shows is left as it is, so an older broken one does not lock the note', async () => {
    files.set('/s/Work/Plan.md', '# Plan\n\n![](assets/old.png)\n')
    const answered = await call('write_note', { path: 'Plan', content: '# Plan\n\n![](assets/old.png)\n\nMore.\n' })
    expect(answered).toMatchObject({ status: 'ok' })
    expect(pictures.kept).toEqual([])
  })
  test('bytes that are not a picture are refused', async () => {
    pictures.work.set('notes.png', new TextEncoder().encode('just words'))
    expect(await call('write_note', { path: 'Plan', content: '![](notes.png)' })).toMatchObject({
      status: 'error',
      code: 'bad_arguments',
    })
  })
})
describe('an account picture an agent links (lxorb/orden-issues#1872)', () => {
  test('that this account shows is written, and put into the note’s space again', async () => {
    await call('write_note', { path: 'First', content: `![](data:image/png;base64,${base64(PNG)})\n` })
    const address = KEPT.exec(files.get('/s/Work/First.md') ?? '')?.[0] ?? ''
    expect(address).not.toBe('')
    pictures.kept.length = 0
    expect(await call('write_note', { path: 'Copy', content: `![](${address})\n` })).toMatchObject({ status: 'ok' })
    expect(files.get('/s/Work/Copy.md')).toContain(address)
    expect(pictures.kept).toMatchObject([{ note: '/s/Work/Copy.md' }])
  })
  test('that is not in Orden is refused', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }))
    try {
      const made = `https://orden.so/i/${'9'.repeat(64)}.png`
      expect(await call('write_note', { path: 'Made up', content: `![](${made})\n` })).toMatchObject({
        status: 'error',
        code: 'not_found',
      })
      expect(files.has('/s/Work/Made up.md')).toBe(false)
    } finally {
      fetched.mockRestore()
    }
  })
})
describe('a picture an agent writes, end to end (lxorb/orden-issues#1872)', () => {
  test('is uploaded, linked by its address, and the note draws it from those bytes', async () => {
    pictures.work.set('assets/plot.png', PNG)
    expect(await call('append_note', { path: 'Plan', content: '![The plot](assets/plot.png)' })).toMatchObject({
      status: 'ok',
    })
    const sent = (docs.editNote.mock.calls.at(-1)?.[2] as { insert_after: string }[])[0]?.insert_after ?? ''
    const address = KEPT.exec(sent)?.[0] ?? ''
    expect(sent).toBe(`![The plot](${address})`)
    const { imageUrl, pictureBytes } = await import('../src/lib/platform/src/api')
    expect(imageUrl(address)).toMatch(/^blob:/)
    const drawn = await pictureBytes(address)
    expect(new Uint8Array((await drawn?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(PNG)
  })
  test('says so when the upload has not landed yet, rather than that it is done everywhere', async () => {
    pictures.uploaded = false
    pictures.work.set('plot.png', PNG)
    const answered = await call('write_note', { path: 'Waiting', content: '![](plot.png)\n' })
    expect(answered).toMatchObject({ status: 'ok', result: { pictures_waiting: [expect.stringMatching(KEPT)] } })
  })
  test('as a screenshot of a page is uploaded like a paste', async () => {
    reads({ html: undefined, png: base64(PNG) })
    await call('capture_to_note', { tab: 'a1', as: 'screenshot' })
    expect(files.get('/s/Work/A page.md')).toMatch(new RegExp(`!\\[\\]\\(${KEPT.source}\\)`))
    expect(pictures.kept).toMatchObject([{ type: 'image/png', note: '/s/Work/A page.md' }])
  })
})
describe('a picture only ever goes into a note through Orden (lxorb/orden-issues#1959)', () => {
  test('an OpenCode-style write of a name link ends as the stored picture, never as the name', async () => {
    picture('/s/Work/abb-niveaulinien-g.png')
    const answered = await call('write_note', {
      path: 'Analysis II/Grundlagen11',
      content: '# Grundlagen 11\n\n![Niveaulinien](abb-niveaulinien-g.png)\n',
    })
    expect(answered).toMatchObject({ status: 'ok' })
    const written = files.get('/s/Work/Analysis II/Grundlagen11.md') ?? ''
    expect(written).toMatch(new RegExp(`!\\[Niveaulinien\\]\\(${KEPT.source}\\)`))
    expect(written).not.toContain('abb-niveaulinien-g.png')
    expect(pictures.kept).toMatchObject([{ note: '/s/Work/Analysis II/Grundlagen11.md' }])
  })
  test('with no one signed in a name link is refused, even when the file is in the space', async () => {
    pictures.signedIn = false
    picture('/s/Work/assets/plot.png')
    const answered = await call('write_note', { path: 'Signed out', content: '![](assets/plot.png)\n' })
    expect(answered).toMatchObject({ status: 'error', code: 'failed' })
    expect(JSON.stringify(answered)).toContain('signed in')
    expect(files.has('/s/Work/Signed out.md')).toBe(false)
    expect(pictures.kept).toEqual([])
  })
  test('add_picture stores bytes and writes the address with its words and size', async () => {
    const answered = await call('add_picture', { path: 'Fresh', data: base64(PNG), alt: 'The plot', width: 320 })
    expect(answered).toMatchObject({ status: 'ok', result: { picture: expect.stringMatching(KEPT) } })
    expect(files.get('/s/Work/Fresh.md')).toMatch(new RegExp(`!\\[The plot\\|320\\]\\(${KEPT.source}\\)`))
    expect(pictures.kept).toMatchObject([{ type: 'image/png', note: '/s/Work/Fresh.md' }])
  })
  test('add_picture takes a picture from the working folder and puts it where at says', async () => {
    pictures.work.set('plots/fig.png', PNG)
    const answered = await call('add_picture', { path: 'Plan', file: 'plots/fig.png', at: { heading: 'Plan' } })
    expect(answered).toMatchObject({ status: 'ok' })
    const edits = docs.editNote.mock.calls.at(-1)?.[2] as { at: unknown; insert_after: string }[]
    expect(edits).toEqual([{ at: { heading: 'Plan' }, insert_after: expect.stringMatching(KEPT) }])
    expect(edits[0]?.insert_after).toMatch(/^!\[\]\(/)
  })
  describe('add_picture from outside Orden', () => {
    const OUTSIDE = '/home/me/shots/plot.png'
    const ADDRESS = 'https://pictures.example/a/plot.png?x=1'
    const wide = (change = {}) => agent({ scopes: [...EVERY, 'files', 'network', 'clipboard'], ...change })
    const asks = () => asked.filter((one) => one.command === 'agents_ask').map((one) => one.args)
    const asksCrate = () => asked.filter((one) => one.command === 'agents_picture').map((one) => one.args)
    const holds = (bytes: Uint8Array | null, type = 'image/png') => {
      const item = { types: [type], getType: () => Promise.resolve(new Blob([(bytes ?? PNG).slice()], { type })) }
      const read = vi.fn(() => (bytes ? Promise.resolve([item]) : Promise.reject(new Error('no'))))
      vi.stubGlobal('navigator', { userAgent: navigator.userAgent, clipboard: { read } })
      return read
    }
    beforeEach(() => {
      fetched = { status: 'ok', result: { body: base64(PNG), base64: true } }
    })
    afterEach(() => vi.unstubAllGlobals())
    test('each source needs its own scope, and nothing is read or asked without it', async () => {
      const read = holds(PNG)
      for (const args of [{ file: OUTSIDE }, { file: '~/plot.png' }, { url: ADDRESS }, { clipboard: true }]) {
        expect(await call('add_picture', { path: 'Plan', ...args }), JSON.stringify(args)).toMatchObject({
          code: 'not_granted',
        })
      }
      expect([...asks(), ...asksCrate()]).toEqual([])
      expect(read).not.toHaveBeenCalled()
    })
    test('a file or an address is read by the crate, whose question or refusal is the answer, and only the note is asked about after', async () => {
      const confirms = wide({ mode: 'confirm' })
      for (const from of [{ file: OUTSIDE }, { url: ADDRESS }]) {
        asked.length = 0
        pictures.kept.length = 0
        const add = () => call('add_picture', { path: 'Plan', ...from }, confirms)
        fetched = { status: 'needs_approval', approval: 'source', summary: 's' }
        expect(await add()).toMatchObject({ approval: 'source' })
        fetched = { status: 'error', code: 'denied', message: 'no' }
        expect(await add()).toMatchObject({ code: 'denied' })
        expect(asks()).toEqual([])
        fetched = { status: 'ok', result: { body: base64(PNG), base64: true } }
        expect(await add()).toMatchObject({ status: 'ok' })
        expect(asksCrate().at(-1)).toEqual({ agent: 'claude-code', thread: undefined, from })
        expect(asks()).toMatchObject([{ category: 'writing' }])
        expect(pictures.kept).toMatchObject([{ name: 'plot.png', note: '/s/Work/Plan.md' }])
      }
    })
    test('a path outside the space is never answered with a picture of the same name in it', async () => {
      const other = new Uint8Array([...PNG, 9, 9])
      picture('/s/Work/assets/plot.png', other)
      pictures.work.set('~/plot.png', other)
      for (const file of [OUTSIDE, '~/plot.png']) {
        pictures.kept.length = 0
        expect(await call('add_picture', { path: 'Plan', file })).toMatchObject({ code: 'not_granted' })
        expect(pictures.kept).toEqual([])
        const { sha256 } = await import('../src/lib/platform/src/api')
        expect(await call('add_picture', { path: 'Plan', file }, wide())).toMatchObject({ status: 'ok' })
        expect(pictures.kept[0]?.address).toContain(await sha256(PNG.slice().buffer))
      }
    })
    test('a whole path into the working folder needs no files scope', async () => {
      const file = '/home/me/.local/share/orden/ai/plot.png'
      pictures.work.set(file, PNG)
      expect(await call('add_picture', { path: 'Plan', file })).toMatchObject({ status: 'ok' })
      expect(asksCrate()).toEqual([])
    })
    test('a file in the space or the working folder is added once the reader said yes', async () => {
      picture('/s/Work/pictures/here.png')
      pictures.work.set('made.png', PNG)
      const confirms = agent({ mode: 'confirm' })
      for (const file of ['pictures/here.png', 'made.png']) {
        answer = { status: 'needs_approval', approval: 'a1', summary: 's' }
        expect(await call('add_picture', { path: 'Plan', file }, confirms), file).toMatchObject({ approval: 'a1' })
        expect(asks().at(-1)).toMatchObject({ category: 'writing' })
        expect(pictures.kept).toEqual([])
      }
    })
    test('an address that answers no picture, half a picture or an error keeps nothing', async () => {
      for (const result of [
        { status: 200, body: '<html>', base64: false },
        { status: 200, body: base64(PNG), base64: true, truncated: true },
        { status: 404, body: base64(PNG), base64: true },
      ]) {
        fetched = { status: 'ok', result }
        expect(await call('add_picture', { path: 'Plan', url: ADDRESS }, wide())).toMatchObject({ status: 'error' })
      }
      expect(pictures.kept).toEqual([])
    })
    test('the clipboard is read once the reader said yes, and must hold a picture', async () => {
      const read = holds(PNG)
      const confirms = wide({ mode: 'confirm' })
      answer = { status: 'needs_approval', approval: 'a1', summary: 's' }
      await call('add_picture', { path: 'Plan', clipboard: true }, confirms)
      expect(read).not.toHaveBeenCalled()
      answer = { status: 'ok', result: {} }
      expect(await call('add_picture', { path: 'Plan', clipboard: true }, confirms)).toMatchObject({ status: 'ok' })
      holds(PNG, 'text/plain')
      expect(await call('add_picture', { path: 'Plan', clipboard: true }, wide())).toMatchObject({ code: 'not_found' })
      holds(null)
      expect(await call('add_picture', { path: 'Plan', clipboard: true }, wide())).toMatchObject({ code: 'failed' })
      expect(pictures.kept).toHaveLength(1)
    })
    test('on a canvas is a card that shows the kept picture, where at says or in free space', async () => {
      const to = { space: 'Home', path: 'board.canvas', data: base64(PNG) }
      expect(await call('add_picture', { ...to, at: { x: 40, y: 60 }, width: 300, height: 100 })).toMatchObject({
        status: 'ok',
        result: { path: 'board.canvas', made: [expect.any(String)], picture: expect.stringMatching(KEPT) },
      })
      expect(await call('add_picture', to)).toMatchObject({ status: 'ok' })
      const { nodes } = JSON.parse(files.get('/s/Home/board.canvas') ?? '{}') as { nodes: Record<string, number>[] }
      const [first, second] = nodes
      expect(first).toMatchObject({ type: 'file', file: expect.stringMatching(KEPT) })
      expect(first).toMatchObject({ x: 40, y: 60, width: 300, height: 100 })
      expect(second?.y).toBeGreaterThanOrEqual(160)
    })
    test('a canvas is not changed once the time to answer ran out', async () => {
      const before = files.get('/s/Home/board.canvas')
      const args = { space: 'Home', path: 'board.canvas', data: base64(PNG) }
      const said = await runAgentVerb('add_picture', args, agent(), AbortSignal.abort())
      expect(said).toMatchObject({ code: 'timeout' })
      expect(files.get('/s/Home/board.canvas')).toBe(before)
    })
    test('on a canvas with no such page nothing is kept', async () => {
      const args = { space: 'Home', path: 'board.canvas', data: base64(PNG), at: { page: 3 } }
      expect(await call('add_picture', args)).toMatchObject({ code: 'bad_arguments' })
      expect(await call('add_picture', { ...args, path: 'gone.canvas', at: {} })).toMatchObject({ status: 'error' })
      expect(pictures.kept).toEqual([])
    })
  })
  test('a folder that holds only pictures is not listed to an agent, and is still there to be named', async () => {
    folders.add('/s/Work/assets')
    folders.add('/s/Home/assets')
    folders.add('/s/Home/Empty')
    for (const [space, found] of [
      ['Work', []],
      ['Home', ['Empty']],
    ] as const) {
      const listed = (await call('list_notes', { space, kind: 'folder' })) as { result: { path: string }[] }
      expect(listed.result.map((one) => one.path)).toEqual(found)
      expect(await call('create_folder', { space, path: 'assets' })).toMatchObject({ result: { made: false } })
    }
  })
  test('add_picture is refused without exactly one source, signed out, or with bytes that are not a picture', async () => {
    for (const args of [{}, { data: base64(PNG), file: 'fig.png' }, { data: base64(PNG), width: 0 }]) {
      expect(await call('add_picture', { path: 'Plan', ...args }), JSON.stringify(args)).toMatchObject({
        status: 'error',
        code: 'bad_arguments',
      })
    }
    expect(await call('add_picture', { path: 'Plan', file: 'missing.png' })).toMatchObject({ code: 'not_found' })
    expect(await call('add_picture', { path: 'Plan', data: base64(new TextEncoder().encode('words')) })).toMatchObject({
      code: 'bad_arguments',
    })
    pictures.signedIn = false
    expect(await call('add_picture', { path: 'Plan', data: base64(PNG) })).toMatchObject({ code: 'failed' })
    expect(docs.editNote).not.toHaveBeenCalled()
    expect(pictures.kept).toEqual([])
  })
})

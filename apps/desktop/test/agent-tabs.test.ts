import { SpaceRoles } from './roles'
import { memoryStorage } from './disk'
import { providePort, runAgentVerb, settingsWindow, webPages } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer } from './disk'
import { answeredWithin, callerOf, type Caller, stopHeard } from '../src/lib/automation/src/api'
import { hearAgents, tellAgents } from '../src/lib/automation/test/fakes'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()

vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
type Args = Record<string, unknown>
const work = { id: 'work', name: 'Work', root: '/s/Work' }
const tab = (id: string, kind: string, path: string | null, more: Args = {}) => ({
  id,
  kind,
  path,
  paneId: 'p1',
  shown: id,
  doc: '',
  note: {
    kind,
    path,
    shared: null as string | null,
    home: 'work' as string | null,
    name: 'Untitled',
    live: { readerAt: null },
  },
  ...more,
})
type FakeTab = ReturnType<typeof tab>
let tabs: FakeTab[] = []
const added = <T extends FakeTab>(made: T) => (tabs.push(made), made)
const showing: Record<string, string> = { p1: 'n1', p2: 'c1' }
const file = { name: 'Plan.md', path: '/s/Work/Plan.md', is_dir: false, modified: 1, created: 1, children: [] }
const pane = (id: string) => ({ kind: 'pane', id, activeTabId: null, linked: false, stacked: false })
const workspace = {
  spaces: [work],
  activeSpaceId: 'work',
  activeSpace: work,
  get tabs() {
    return tabs
  },
  activeTabId: 'n1',
  previewTabId: 'd1',
  panes: {
    focusedId: 'p1',
    frame: {
      kind: 'split',
      id: 's1',
      along: 'row',
      parts: ['p1', 'p2'].map((id) => ({ share: 0.5, frame: pane(id) })),
    },
    at: (id: string) => (['p1', 'p2'].includes(id) ? { id } : null),
    equalise: vi.fn(),
  },
  moveTab: vi.fn((id: string, to: string) => {
    for (const one of tabs) if (one.id === id) one.paneId = to
  }),
  get active() {
    return tabs.find((one) => one.id === this.activeTabId) ?? null
  },
  wholeTree: { name: 'Work', path: '/s/Work', is_dir: true, modified: 0, created: 0, children: [file] },
  outside: (path: string) => !path.startsWith('/s/Work/'),
  showing: (id: string) => tabs.find((one) => one.id === showing[id]) ?? null,
  spaceOf: (note: { home: string | null }) => note.home,
  webAddressOf: () => null,
  documentAt: () => null,
  noteText: (path: string) => Promise.resolve(path === file.path ? '# Plan\n' : null),
  openUnsaved: vi.fn((kind: string, ..._how: unknown[]) => added(tab(`new-${kind}`, kind, null))),
  openPage: vi.fn((_url: string, _how: string) => added(tab('web-new', 'web', null)).id),
  openGraph: vi.fn(),
  open: vi.fn(() => Promise.resolve()),
  openEntry: vi.fn(() => Promise.resolve()),
  save: vi.fn((_tab: FakeTab, folder: string, name: string) => Promise.resolve(`${folder}/${name}`)),
  rename: vi.fn(() => Promise.resolve()),
  activate: vi.fn(),
  split: vi.fn(),
  canSplit: vi.fn(() => true),
  loadTree: vi.fn(() => Promise.resolve()),
  scheduleSession: vi.fn(),
}
vi.mock('../src/lib/workspace/src/api', () => ({ workspace, agentMarks: { on: {} } }))
const OK = { status: 'ok', result: {} }
const NEEDS = { status: 'needs_approval', approval: 'a1', summary: 'Ask' }
let answer: Args = OK
const asked: { command: string; args: Args }[] = []
const askedAs = () => asked.filter((one) => one.command === 'agents_ask').map((one) => one.args.category)
vi.mock('../src/lib/platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../src/lib/platform/src/tauri')>()),
  invoke: (command: string, args: Args = {}) => {
    asked.push({ command, args })
    const root = workspace.spaces.find((one) => String(args.path).startsWith(`${one.root}/`))?.root ?? null
    const answers: Record<string, unknown> = {
      path_exists: ['/s/Work/Report.pages.pdf', file.path].includes(String(args.path)),
      held_at: { root, written: root, path: args.path },
      write_note: args.fresh === undefined ? null : freshAnswer(args),
      agents_ask: answer,
    }
    return Promise.resolve(answers[command] ?? null)
  },
}))
vi.mock('../src/lib/automation/src/agent-events', () => import('../src/lib/automation/test/fakes'))
void hearAgents(stopHeard)
providePort('agents.reader', {
  knows: () => Promise.resolve(false),
  waiting: () => Promise.resolve(0),
  ask: () => Promise.resolve(''),
  answer: () => undefined,
  heard: () => Promise.resolve(null),
  asked: () => Promise.resolve(() => undefined),
  gone: () => Promise.resolve(),
})
const docs = {
  readNote: vi.fn((at: { path: string }) => Promise.resolve({ path: at.path, rev: 'r1', text: 'words' })),
  writeNote: vi.fn((_agent: unknown, at: { path: string }) => Promise.resolve({ path: at.path, rev: 'r2' })),
}
vi.mock('../src/lib/agent-docs/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/agent-docs/src/api')>()),
  agentDocs: () => Promise.resolve({ notes: docs }),
}))
const { revOf } = await import('../src/lib/agent-docs/src/api')
providePort('web.pages', { ...webPages(), addressOf: () => null })
vi.mock('../src/lib/panes/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/panes/src/api')>()),
  views: { of: () => null },
}))
vi.mock('../src/lib/sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
vi.mock('../src/lib/modes/src/api', () => ({ modes: { pagesPaper: 'a4' }, choices: { page: undefined } }))
const openDocument = vi.fn((_path: string) => Promise.reject(new Error('no PDF here')))
vi.mock('../src/lib/pdf/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/pdf/src/api')>()),
  openDocument,
}))
const { canWriteAt } = await import('../src/lib/sharing/src/api')
const gone = { kind: 'note', purgeAt: 9 }
const trash = {
  error: null,
  items: [
    {
      ...gone,
      id: 'device:1',
      ref: '1',
      name: 'Old.md',
      from: '/s/Work/archive/Old.md',
      deletedAt: 5,
      source: 'device',
    },
    { ...gone, id: 'note:2', ref: '2', name: 'Diary.md', deletedAt: 4, source: 'account' },
  ],
  load: () => Promise.resolve(),
  restore: vi.fn((_item: unknown) => Promise.resolve()),
  restorable: ({ from }: { from: string }) => canWriteAt(from),
}
vi.mock('../src/lib/trash/src/api', () => ({ trash }))
const showPad = vi.fn()
vi.mock('../src/lib/scratchpad/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/scratchpad/src/api')>()),
  pad: () => Promise.resolve({ where: () => Promise.resolve('/app/Scratchpad.md'), show: showPad }),
}))
const card = { id: 'card-1', type: 'text', text: 'Idea', x: 0, y: 0, width: 200, height: 60 }
const drawn = {
  picked: ['card-1'],
  canvas: { nodes: [card], edges: [], ink: [] },
  make: vi.fn((change: (canvas: unknown) => unknown) => change(drawn.canvas)),
}
vi.mock('../src/lib/canvas/src/store.svelte', () => ({
  CanvasStore: { drawing: (note: unknown) => (note === tabs[2]?.note ? drawn : null) },
}))
const [pwsh, bash] = [
  { id: 'pwsh', name: 'PowerShell' },
  { id: 'bash', name: 'Git Bash' },
]
vi.mock('../src/lib/terminal/src/shells.svelte', () => ({
  shells: { ask: () => Promise.resolve([pwsh, bash]), chosen: pwsh },
}))
const openTerminal = vi.fn((shell: string, _where: unknown) =>
  Promise.resolve(added(tab(`term-${shell}`, 'terminal', null))),
)
vi.mock('../src/lib/terminal/src/open', () => ({ openTerminal }))
const renameTerminal = vi.fn((_tab: unknown, _name: string) => Promise.resolve())
vi.mock('../src/lib/terminal/src/rename', () => ({ renameTerminal }))
const running = new Set<string>()
vi.mock('../src/lib/terminal/src/running', () => ({ shellRunning: (id: string) => running.has(id) }))
vi.mock('../src/lib/terminal/src/history', () => ({
  peekHistory: () => Promise.resolve({ cols: 80, rows: 24, at: 7, text: '\x1b[32mbuilt\x1b[0m\r\nok\r\n' }),
}))
let rows: string[] = []
let typed: string[] = []
let picked = 'On branch'
const typeIn = (data: string) => {
  typed.push(data)
  rows.splice(rows.length - 1, 0, `> ${data.trim()}`, 'done')
}
const term = {
  get buffer() {
    const getLine = (at: number) =>
      at in rows ? { isWrapped: false, translateToString: () => rows[at] ?? '' } : undefined
    return { active: { type: 'normal', baseY: 0, cursorY: rows.length - 1, length: rows.length, getLine } }
  },
  modes: { applicationCursorKeysMode: false },
  getSelection: () => picked,
  input: typeIn,
  onWriteParsed: () => ({ dispose: () => undefined }),
}
const LIVE = { blocked: null as { why: string; lasting: boolean } | null, held: false, ended: false, again: 0 }
let online = { ...LIVE }
vi.mock('../src/lib/terminal/src/sessions.svelte', () => ({
  sessionOf: (at: FakeTab) => {
    const isOnline = at.path?.endsWith('.term') === true || at.doc.startsWith('{"v":1')
    const still = running.has(at.id) ? null : { why: 'its shell is not running', lasting: false }
    const blocked = () => (isOnline ? online.blocked : still)
    return {
      term,
      host: { isConnected: true },
      online: isOnline,
      current: blocked() === null,
      agentHeld: isOnline && online.held,
      ended: isOnline && online.ended,
      startAgain: () => {
        online = { ...LIVE, again: online.again + 1 }
        running.add(at.id)
      },
      agentBlocked: blocked,
      ready: (_patience: number, signal: AbortSignal) =>
        isOnline && online.blocked?.lasting === false
          ? new Promise((go) => (signal.aborted ? go(null) : signal.addEventListener('abort', go)))
          : Promise.resolve(),
      agentTyped: (data: string) => blocked()?.why ?? (typeIn(data), null),
    }
  },
}))
let signedIn = true
vi.mock('../src/lib/accounts/src/account.svelte', async (original) => {
  const real = await original<typeof import('../src/lib/accounts/src/account.svelte')>()
  Object.defineProperty(real.account, 'me', { get: () => (signedIn ? 'token' : null) })
  return real
})
const AWAKE = { allowed: true, machine: { id: 'm_1', state: 'awake', held: false } as object | null }
const machine = { known: AWAKE, refused: null as string | null, refresh: () => Promise.resolve() }
vi.mock('../src/lib/terminal/src/online/machine.svelte', () => ({ machine }))
const session = { createdAt: 1, space: 'work', trashed: false, title: null, alive: null, at: 2 }
vi.mock('../src/lib/terminal/src/online/calls', () => ({
  listed: () =>
    Promise.resolve([
      { ...session, term: 'f1', session: 's_build', path: 'Build.term', program: 'node' },
      { ...session, term: null, session: 's_new', path: null, program: null, alive: true },
    ]),
}))
vi.mock('../src/lib/sync-client/src/runner.svelte', () => ({
  runner: { fileOf: (id: string) => (id === 'f1' ? '/s/Work/Build.term' : null) },
}))
const ONLINE = { shown: 'Terminal', doc: '{"v":1,"machine":"m_1","session":"s_new"}\n' }
const madeOnline = vi.fn((_beside: string | null, _activate: boolean) =>
  Promise.resolve(added(tab('online-new', 'terminal', null, ONLINE))),
)
vi.mock('../src/lib/terminal/src/online/open', () => ({ madeOnline }))
await import('./agent-verbs-wired')
const settings = { ...settingsWindow(), show: vi.fn() }
providePort('settings.window', settings)
const SCOPES = ['context', 'notes.read', 'notes.write', 'tree', 'workspace', 'terminal', 'workspace.focus']
const agent = (change: Args = {}): Caller =>
  callerOf({
    id: 'claude-code',
    name: 'Claude Code',
    scopes: SCOPES,
    spaces: 'all',
    mode: 'unsupervised',
    programs: ['git'],
    ...change,
  })
const READER: Caller = { agent: null }
const onlyWork = () => agent({ spaces: ['Work'] })
const call = (verb: string, args: Args, caller = agent()) =>
  answeredWithin(caller, null, (over) => runAgentVerb(verb, args, caller, over))
const inTabs = (op: string, args: Args = {}, caller = agent()) => call('workspace_tabs', { op, ...args }, caller)
beforeEach(() => {
  tabs = [
    tab('n1', 'note', '/s/Work/Plan.md', { shown: 'Plan' }),
    tab('d1', 'note', null, { shown: 'Draft' }),
    tab('c1', 'canvas', null, { paneId: 'p2' }),
    tab('t1', 'terminal', null, { shown: 'PowerShell', doc: '{"shell":"pwsh","folder":null,"key":"k1"}' }),
  ]
  online = { ...LIVE }
  Object.assign(machine, { known: AWAKE, refused: null })
  signedIn = true
  theirs.clear()
  workspace.activeTabId = 'n1'
  running.clear()
  rows = ['PS C:\\> git status', 'On branch main', '']
  typed = []
  picked = 'On branch'
  answer = OK
  asked.length = 0
  vi.clearAllMocks()
})
describe('where the reader is', () => {
  test('is every tab with its pane and state, and what is picked in the one in front', async () => {
    expect(await call('get_context', {})).toMatchObject({
      result: {
        space: 'Work',
        selected: { id: 'n1', kind: 'note', path: 'Plan.md', selected: true, front: true },
        tabs: [
          { id: 'n1', pane: 'p1', front: true },
          { id: 'd1', unsaved: true, preview: true, front: false },
          { id: 'c1', kind: 'canvas', unsaved: true, pane: 'p2', front: true, selected: false },
          { id: 't1', kind: 'terminal', running: false },
        ],
      },
    })
    workspace.activeTabId = 'c1'
    expect(await call('get_context', {})).toMatchObject({ result: { selection: { picked: ['card-1'] } } })
    workspace.activeTabId = 't1'
    running.add('t1')
    picked = 'x'.repeat(20_001)
    expect(await call('get_context', {})).toMatchObject({
      result: { selection: { running: true, selected: 'x'.repeat(20_000), truncated: true } },
      untrusted: 'tab titles and terminal output',
    })
  })
  test.each(['note', 'graph', 'chat', 'terminal'])(
    'a %s made in no space is reached by an agent with every space, and by none granted some',
    async (kind) => {
      added(tab('x1', kind, null)).note.home = null
      workspace.activeTabId = 'x1'
      expect(await call('get_context', {})).toMatchObject({ result: { selected: { id: 'x1' } } })
      expect(await call('get_context', {}, onlyWork())).toMatchObject({ result: { selected: null } })
    },
  )
})
describe('a tab an agent makes', () => {
  test('is of any kind, behind and beside the one in front, once the reader said yes', async () => {
    const kinds: [Args, object, ReturnType<typeof vi.fn>, unknown[]][] = [
      [
        { kind: 'note', content: 'Hi' },
        { id: 'new-note' },
        workspace.openUnsaved,
        ['note', '', undefined, 'n1', false],
      ],
      [
        { kind: 'canvas' },
        { id: 'new-canvas' },
        workspace.openUnsaved,
        ['canvas', expect.stringContaining('"nodes"'), undefined, 'n1', false],
      ],
      [
        { kind: 'web', url: 'https://a.example/' },
        { id: 'web-new' },
        workspace.openPage,
        ['https://a.example/', 'behind'],
      ],
      [
        { kind: 'terminal', shell: 'git bash', cwd: 'src' },
        { id: 'term-bash', kind: 'terminal' },
        openTerminal,
        ['bash', { folder: '/s/Work/src', beside: 'n1', activate: false }],
      ],
      [{ kind: 'online' }, { id: 'online-new', online: true, running: false }, madeOnline, ['n1', false]],
    ]
    for (const [args, made, open, how] of kinds) {
      answer = NEEDS
      expect(await inTabs('new', args, agent({ mode: 'confirm' }))).toMatchObject({ status: 'needs_approval' })
      expect(open).not.toHaveBeenCalledWith(...how)
      answer = OK
      expect(await inTabs('new', args)).toMatchObject({ result: made })
      expect(open).toHaveBeenLastCalledWith(...how)
    }
    expect(docs.writeNote.mock.lastCall?.slice(1)).toEqual([{ path: '', tab: 'new-note' }, 'Hi', revOf('')])
    expect(workspace.activate).not.toHaveBeenCalled()
  })
  test.each([
    [{ kind: 'note', background: false }, 'workspace_tabs takes no background.'],
    [{ kind: 'web', url: 'file:///C:/secret.txt' }, ''],
    [{ kind: 'terminal', shell: 'fish' }, 'Git Bash'],
  ])('is refused as %j', async (args, why) => {
    const message = expect.stringContaining(why) as string
    expect(await inTabs('new', args)).toMatchObject({ code: 'bad_arguments', message })
    expect(tabs).toHaveLength(4)
  })
})
test('the views, the tabs and the panes are the reader’s to open, move and arrange, never an agent’s', async () => {
  const ops: [string, Args, ReturnType<typeof vi.fn>, unknown[]][] = [
    ['arrange', { layout: 'even' }, workspace.panes.equalise, []],
    ['open', { view: 'graph' }, workspace.openGraph, []],
    ['open', { view: 'scratchpad' }, showPad, [null, false]],
    ['open', { view: 'settings', section: 'ai' }, settings.show, ['ai']],
    ['move', { tab: 'n1', pane: 'p2', at: 0 }, workspace.moveTab, ['n1', 'p2', 0]],
    ['move', { tab: 'c1', toward: 'left' }, workspace.moveTab, ['c1', 'p1', null]],
    ['arrange', { layout: 'single' }, workspace.moveTab, ['n1', 'p1']],
    ['arrange', { layout: 'rows', tab: 'n1' }, workspace.split, ['column', 'n1']],
  ]
  for (const [op, args, does, how] of ops) {
    does.mockClear()
    expect(await inTabs(op, args, agent({ mode: 'autonomous' })), op).toMatchObject({ code: 'by_hand' })
    expect(does).not.toHaveBeenCalled()
    expect(await inTabs(op, args, READER), op).toMatchObject({ status: 'ok' })
    expect(does).toHaveBeenLastCalledWith(...how)
  }
  workspace.canSplit.mockReturnValueOnce(false)
  expect(await inTabs('split', { tab: 'n1' }, READER)).toMatchObject({ code: 'failed' })
  for (const [op, args] of [
    ['open', { view: 'settings', section: 'nope' }],
    ['move', { tab: 'n1', toward: 'up' }],
    ['move', { tab: 'n1', pane: 'p9' }],
    ['arrange', { layout: 'grid' }],
  ] as const) {
    expect(await inTabs(op, args, READER), JSON.stringify(args)).toMatchObject({ code: 'bad_arguments' })
  }
})
describe('a tab is', () => {
  test('renamed as its file, or by its own name while it has none', async () => {
    expect(await inTabs('rename', { tab: 'n1', name: 'Roadmap' })).toMatchObject({ result: { to: 'Roadmap.md' } })
    expect(workspace.rename).toHaveBeenCalledWith('/s/Work/Plan.md', 'Roadmap.md')
    expect(await inTabs('rename', { tab: 'd1', name: 'Ideas' })).toMatchObject({ result: { id: 'd1' } })
    expect(tabs[1]?.note.name).toBe('Ideas')
    await inTabs('rename', { tab: 't1', name: 'Server' })
    expect(renameTerminal).toHaveBeenCalledWith(tabs[3], 'Server')
    expect(await inTabs('rename', { tab: 'd1', name: 'a/b' })).toMatchObject({ code: 'bad_arguments' })
  })
  test('saved at a path under the ending of its kind, once, and never into a space shared to be read', async () => {
    const map = { tab: 'c1', path: 'boards/Map' }
    theirs.add('/s/Work')
    expect(await inTabs('save', map)).toMatchObject({ code: 'read_only' })
    theirs.clear()
    expect(await inTabs('save', { tab: 'n1', path: 'x' })).toMatchObject({ code: 'exists' })
    expect(workspace.save).not.toHaveBeenCalled()
    expect(await inTabs('save', map)).toMatchObject({ result: { path: 'boards/Map.canvas' } })
    expect(workspace.save).toHaveBeenCalledWith(tabs[2], '/s/Work/boards', 'Map.canvas')
  })
  test('read as its file, or as the draft or canvas it is, and refused where a path names another note', async () => {
    const plan = [{ path: 'Plan.md', space: 'work' }, '/s/Work/Plan.md', undefined]
    for (const [args, read] of [
      [{ tab: 'n1' }, plan],
      [{ tab: 'n1', path: 'Plan' }, plan],
      [{ tab: 'd1' }, [{ path: '', space: 'work', tab: 'd1' }, null, undefined]],
      [{ tab: 'scratchpad' }, [{ path: 'Scratchpad.md', space: 'work', tab: 'scratchpad' }, null, undefined]],
    ] as const) {
      await call('read_note', args)
      expect(docs.readNote).toHaveBeenLastCalledWith(...read)
    }
    docs.readNote.mockClear()
    for (const tab of ['scratchpad', 'n1', 'd1']) {
      const message = expect.stringContaining('name different notes') as string
      const said = await call('read_note', { path: 'Inbox.md', tab })
      expect(said).toMatchObject({ code: 'bad_arguments', message })
    }
    expect(await call('read_note', { tab: 'c1' })).toMatchObject({ code: 'bad_arguments' })
    expect(await call('read_note', { tab: 'nope' })).toMatchObject({ code: 'no_such_tab' })
    expect(docs.readNote).not.toHaveBeenCalled()
    expect(await call('read_canvas', { tab: 'c1' })).toMatchObject({ result: { path: '', nodes: [card], ink: 0 } })
    const ops = [{ op: 'edit_text', id: 'card-1', text: 'Plan' }]
    expect(await call('edit_canvas', { tab: 'c1', ops })).toMatchObject({ result: { path: '' } })
    expect(drawn.make.mock.results[0]?.value).toMatchObject({ canvas: { nodes: [{ text: 'Plan' }] } })
    added(tab('pdf1', 'pdf', '/s/Work/paper.pdf'))
    await call('read_pdf', { tab: 'pdf1' })
    expect(openDocument).toHaveBeenCalledWith('/s/Work/paper.pdf')
  })
})
test('a file is made as its ending or its kind says, never over one, nor a notebook beside a PDF it would take for its paper', async () => {
  const made = async (args: Args) => {
    asked.length = 0
    const said = (await call('create_note', args)) as { code?: string }
    const written = asked.find((one) => one.command === 'write_note')?.args
    return [said.code ?? written?.path, written?.content as string | undefined] as const
  }
  const [map, drawing] = await made({ path: 'boards/Map.canvas' })
  expect([map, JSON.parse(drawing ?? '')]).toMatchObject(['/s/Work/boards/Map.canvas', { nodes: [] }])
  const [lecture, sheets] = await made({ path: 'Lecture', kind: 'pages' })
  expect([lecture, JSON.parse(sheets ?? '')]).toMatchObject(['/s/Work/Lecture.pages', { nodes: [{}] }])
  const [page, link] = await made({ path: 'Docs', kind: 'web', url: 'https://docs.example/' })
  expect([page, link]).toEqual(['/s/Work/Docs.url', expect.stringContaining('URL=https://docs.example/')])
  expect([
    await made({ path: 'Plan.md' }),
    await made({ path: 'Report', kind: 'pages' }),
    await made({ path: 'Docs.url' }),
    await made({ path: 'x', kind: 'sheet' }),
  ]).toEqual(['exists', 'exists', 'bad_arguments', 'bad_arguments'].map((code) => [code, undefined]))
})
test('Recently deleted lists and puts back only what is in reach, what others can write as data, and nothing where it may only be read', async () => {
  const deleted = (args: Args) => call('recently_deleted', args, onlyWork())
  const one = { op: 'restore', id: 'device:1' }
  const listed = await deleted({ op: 'list' })
  expect(listed).toMatchObject({ result: [{ id: 'device:1', name: 'Old.md', from: 'Work/archive' }] })
  expect((listed as { result: unknown[] }).result).toHaveLength(1)
  expect(listed).not.toHaveProperty('untrusted')
  theirs.share('/s/Work')
  expect(await deleted({ op: 'list' })).toMatchObject({ untrusted: 'shared space Work' })
  expect(await deleted({ op: 'restore', id: 'note:2' })).toMatchObject({ code: 'not_found' })
  theirs.add('/s/Work')
  expect(await deleted(one)).toMatchObject({ code: 'read_only' })
  expect(trash.restore).not.toHaveBeenCalled()
  theirs.clear()
  expect(await deleted(one)).toMatchObject({ result: { restored: true, from: 'Work/archive' } })
  expect(trash.restore).toHaveBeenCalledWith(trash.items[0])
})
describe('a terminal', () => {
  const type = (args: Args, caller?: Caller) => call('type_terminal', { wait_ms: 1, ...args }, caller)
  const LOG = { tab: 'o1', text: 'git log' }
  beforeEach(() => void added(tab('o1', 'terminal', '/s/Work/Build.term', { shown: 'Build' })))
  test.each(['t1', 'o1'])(
    'here or online (%s) is read, typed into and run in, each line asked first with its Enter, and Ctrl+C alone not',
    async (tab) => {
      running.add(tab)
      expect(await call('read_terminal', { tab, lines: 1 })).toMatchObject({
        result: { tab, running: true, output: 'On branch main', truncated: true },
        untrusted: 'terminal output',
      })
      const said = { result: { tab, typed: 'git log + Enter' }, untrusted: 'terminal output' }
      expect(await type({ tab, text: 'git log', enter: null })).toMatchObject(said)
      expect(await call('run_terminal', { tab, command: 'git log', timeout_ms: 1 })).toMatchObject(said)
      expect([typed, askedAs()]).toEqual([
        ['git log\r', 'git log\r'],
        ['terminal', 'terminal'],
      ])
      typed = []
      answer = NEEDS
      for (const going of [type({ tab, text: 'rm -rf x' }), call('run_terminal', { tab, command: 'rm -rf x' })]) {
        expect(await going).toMatchObject({ status: 'needs_approval' })
      }
      expect(typed).toEqual([])
      asked.length = 0
      await type({ tab, keys: ['Ctrl+C'] })
      expect([typed, askedAs()]).toEqual([['\x03'], []])
    },
  )
  test('takes one line of at most 10000 characters and at most 100 known keys, and none from the command line', async () => {
    running.add('t1')
    const long = `git ${'x'.repeat(10_000)}`
    for (const args of [{ keys: Array(101).fill('Ctrl+C') }, { keys: ['F13'] }, { text: 'a\nb' }, { text: long }]) {
      expect(await type({ tab: 't1', ...args })).toMatchObject({ code: 'bad_arguments' })
    }
    expect(await call('run_terminal', { command: long })).toMatchObject({ code: 'bad_arguments' })
    expect(await type({ tab: 't1', text: 'ls' }, READER)).toMatchObject({ code: 'by_hand' })
    expect([typed, askedAs()]).toEqual([[], []])
  })
  test('is let go of at the stop: a command with Ctrl+C, a read that waits for its connection at once', async () => {
    running.add('t1')
    const going = call('run_terminal', { tab: 't1', command: 'git status', timeout_ms: 60_000 })
    await vi.waitFor(() => expect(typed).toEqual(['git status\r']))
    tellAgents({ kind: 'stopped', closed: false })
    expect(await going).toMatchObject({ code: 'stopped' })
    expect(typed).toEqual(['git status\r', '\x03'])
    online.blocked = { why: 'connecting', lasting: false }
    let answered: unknown
    void call('read_terminal', { tab: 'o1' }).then((one) => (answered = one))
    await vi.waitFor(() => {
      tellAgents({ kind: 'stopped', closed: false })
      expect(answered).toMatchObject({ code: 'stopped' })
    })
  })
  test.each([
    ['another device holds', { why: 'Laptop holds this session', lasting: true }, true, 'by_hand'],
    ['its owner keeps to themselves', { why: 'its owner types in it alone', lasting: true }, false, 'not_granted'],
  ])('that %s is read as it last was, never typed in or taken over', async (_what, blocked, held, code) => {
    Object.assign(online, { blocked, held })
    expect(await type(LOG)).toMatchObject({ code })
    expect([typed, online.again]).toEqual([[], 0])
    expect(await call('read_terminal', { tab: 'o1' })).toMatchObject({ result: { tab: 'o1', last_screen: true } })
  })
  test('online is listed with its machine, its sessions in reach and the tab or file each opens in, or why not', async () => {
    const list = (caller?: Caller) => inTabs('list', { kind: 'online' }, caller)
    added(tab('o2', 'terminal', null, ONLINE))
    const made = { session: 's_new', name: 'Terminal', alive: true, tab: 'o2' }
    expect(await list()).toMatchObject({
      result: {
        ...AWAKE,
        sessions: [{ session: 's_build', name: 'node', space: 'work', path: 'Build.term', tab: 'o1' }, made],
      },
      untrusted: 'tab titles and terminal output',
    })
    workspace.activeSpace = { id: 'other', name: 'Other', root: '/s/Other' }
    workspace.spaces.push(workspace.activeSpace)
    const elsewhere = (await list(agent({ spaces: ['Other'] }))) as { result: { sessions: { session: string }[] } }
    workspace.spaces.pop()
    workspace.activeSpace = work
    expect(elsewhere.result.sessions.map((one) => one.session)).toEqual(['s_new'])
    for (const allowed of [true, false]) {
      machine.known = { allowed, machine: null }
      expect(await list()).toMatchObject({ result: { allowed, machine: null, sessions: [] } })
    }
    machine.refused = 'off'
    expect(await list()).toMatchObject({ code: 'failed', message: expect.stringContaining('off:') as string })
    signedIn = false
    expect(await list()).toMatchObject({ code: 'not_granted' })
  })
})

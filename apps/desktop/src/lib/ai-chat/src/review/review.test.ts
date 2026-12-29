import { EditorState, type TransactionSpec } from '@orden/editor'
import { reviewMarks, reviewMarksOf } from '@orden/editor/review'
import { providePort, WriteRefused } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { NoteDoc } from '../../../documents/src/api'
import type { Thread, Turn } from '../../../ai-providers/src/api'

providePort('shell.notice', { say: () => undefined })
const fake = vi.hoisted(() => ({
  desk: null as unknown as ReturnType<typeof import('../../../agent-docs/src/test-desk').deskWith>,
  documents: [] as NoteDoc[],
  removed: [] as string[],
  opened: [] as string[],
  unreadable: new Set<string>(),
  away: false,
  returning: false,
  moves: [] as string[][],
  undone: {
    stack: [] as { kind: string; path: string; content: string; back: string }[],
    turns: 0,
    inTurn<T>(work: () => Promise<T>) {
      this.turns += 1
      return work()
    },
  },
  unwritable: new Set<string>(),
  shared: new Set<string>(),
  arriving: new Map<string, string>(),
  rewound: [] as string[],
  summed: [] as string[],
  held: new Map<string, Thread>(),
}))
vi.mock('../store/setup', () => ({
  engineOf: () => Promise.resolve({ rewound: (thread: Thread) => fake.rewound.push(thread.id) }),
}))
vi.mock('../../../automation/src/api', async () => {
  const movedIn = async (root: string, from: string, to: string) => {
    fake.moves.push([root, from, to])
    const [was, now] = [`${root}/${from}`, `${root}/${to}`]
    const words = fake.desk.disk.get(was)
    if (words === undefined) return
    if (fake.desk.disk.has(now)) throw new Error(`${to} is taken`)
    fake.desk.disk.delete(was)
    fake.desk.disk.set(now, words)
    const { tracksMoved } = await import('../../../agent-docs/src/tracks')
    tracksMoved(was, now)
  }
  return {
    automationMoving: () => Promise.resolve({ movedIn }),
  }
})
vi.mock('../../../workspace/src/api', () => ({
  fileUndoing: () =>
    Promise.resolve({
      putBack: async (
        ws: { fileCame(path: string, kind: 'file', back: string | null): Promise<void> },
        step: { path: string; content: string; back?: string },
      ) => {
        const path = fake.desk.disk.has(step.path) ? step.path.replace('.md', ' 2.md') : step.path
        fake.desk.disk.set(path, step.content)
        await ws.fileCame(path, 'file', step.back ?? null)
        return path
      },
    }),
  workspace: {
    get documents() {
      return fake.documents
    },
    spaces: [
      { id: 's1', name: 'Space', root: '/space' },
      { id: 's2', name: 'Other', root: '/other' },
      { id: 's3', name: 'space', root: '/space2' },
    ],
    noteText: (path: string) => (fake.unreadable.has(path) ? Promise.resolve(null) : fake.desk.desk.noteText(path)),
    remove: (path: string) => {
      if (fake.shared.has(path)) return Promise.resolve()
      fake.removed.push(path)
      fake.undone.stack.push({ kind: 'delete', path, content: fake.desk.disk.get(path) ?? '', back: 't1' })
      fake.desk.disk.delete(path)
      return Promise.resolve()
    },
    get undone() {
      return fake.undone
    },
    fileCame: async (path: string, _kind: string, back: string | null) => {
      const { tracksCame } = await import('../../../agent-docs/src/tracks')
      await tracksCame(path, (at) => Promise.resolve(fake.desk.disk.get(at) ?? null), back !== null)
    },
    open: (path: string) => {
      fake.opened.push(path)
      return Promise.resolve()
    },
    activeSpace: { id: 's1', name: 'Space', root: '/space' },
    goto: null,
  },
}))
vi.mock('../../../agent-docs/src/late', async () => {
  const edit = await import('../../../agent-docs/src/edit')
  const tracks = await import('../../../agent-docs/src/tracks')
  const { located } = await import('../../../agent-docs/src/desk')
  const at = (path: string) => located(fake.desk.desk, { path: path.slice('/space/'.length), space: 's1' })
  return {
    onTracks: tracks.onTracks,
    trackedAgents: tracks.trackedAgents,
    tracksOf: tracks.tracksOf,
    tracksAside: tracks.tracksAside,
    undoSomeIn: (agent: { id: string; name: string }, path: string, ids: ReadonlySet<string>, token?: string) =>
      edit.undoSomeAt(fake.desk.desk, agent, at(path), ids, token),
    putBackIn: (agent: { id: string; name: string }, path: string, token: string) =>
      edit.putBackAt(fake.desk.desk, agent, at(path), token),
  }
})
vi.mock('../../../platform/src/writes', () => ({
  invokeArriving: (command: string, { path }: { path: string }) => {
    if (command === 'root_identity') return Promise.resolve(fake.away ? null : path)
    const there = fake.unreadable.has(path) || (path.endsWith('.md') ? fake.desk.disk.has(path) : !fake.away)
    if (fake.returning) fake.away = false
    return Promise.resolve(there)
  },
}))
vi.mock('../chat/sends', () => ({
  answeringAt: (provider: string) => (provider.startsWith('p') ? `t-${provider}` : null),
  heldThread: (id: string) => fake.held.get(id) ?? null,
  onSend: () => () => undefined,
  onSent: () => () => undefined,
}))
vi.mock('../../../agent-docs/src/presence', () => ({ showAgent: () => undefined }))
vi.mock('../../../ai-providers/src/keys', () => ({ readKey: () => Promise.resolve('') }))
vi.stubGlobal('fetch', (_url: string, { body }: { body: string }) => {
  fake.summed.push((JSON.parse(body) as { messages: [{ content: string }] }).messages[0].content)
  const said = { choices: [{ delta: { content: 'summary' }, finish_reason: 'stop' }] }
  const counted = { choices: [], usage: { prompt_tokens: 5, completion_tokens: 1 } }
  return Promise.resolve(new Response([said, counted].map((one) => `data: ${JSON.stringify(one)}\n\n`).join('')))
})
const LOCAL = { id: 'p', kind: 'compatible', model: 'm', name: 'P', baseUrl: 'http://localhost:1' } as const
vi.mock('../../../file-writes/src/api', () => ({
  writeIfAbsent: (path: string, words: string) => {
    if (fake.unwritable.has(path)) return Promise.reject(new Error('the disk is full'))
    if (fake.shared.has(path)) return Promise.reject(new WriteRefused(path, 'read'))
    const lands = fake.arriving.get(path)
    if (lands !== undefined) fake.desk.disk.set(path, lands)
    if (fake.desk.disk.has(path)) return Promise.resolve(false)
    fake.desk.disk.set(path, words)
    return Promise.resolve(true)
  },
}))
const { deskWith } = await import('../../../agent-docs/src/test-desk')
const { editNote } = await import('../../../agent-docs/src/edit')
const { review, switchBranch } = await import('./review.svelte')
const { COMPACTED, compactionIn, readOutside, toldTurn } = await import('../chat/transcript')
const { estimateText } = await import('../chat/usage')
const { busy } = await import('../../../ui-kit/src/busy.svelte')
const { ai } = await import('../../../ai-providers/src/api')
class Viewer {
  state: EditorState
  constructor(note: NoteDoc) {
    this.state = EditorState.create({ doc: note.live!.text, extensions: [reviewMarks()] })
    note.live!.join(this)
  }
  dispatch(spec: TransactionSpec) {
    this.state = this.state.update(spec).state
  }
}
let made = 0
let clock = 1_000
function aThread(mode: Thread['mode'] = 'approve'): Thread & { provider: string } {
  made++
  const provider = `p${String(made)}`
  const thread: Thread & { provider: string } = {
    id: `t-${provider}`,
    space: 's1',
    title: '',
    provider,
    model: 'm',
    effort: 'auto',
    mode,
    turns: [],
    usage: { input: 0, cached: 0, output: 0, reasoning: 0, window: null },
    created: 0,
    updated: 0,
  }
  fake.held.set(thread.id, thread)
  return thread
}
const panelOf = () => {
  const panel = {
    text: '',
    send: vi.fn(),
    touched: vi.fn(),
    alone: vi.fn((_: Thread, work: (signal: AbortSignal) => Promise<'end'>) => work(new AbortController().signal)),
    fill: (_: Thread, text: string) => {
      panel.text = text
    },
    unfill: vi.fn((_: Thread, _text: string) => {
      panel.text = ''
    }),
  }
  return panel
}
async function message(
  thread: Thread,
  words: string,
  edits: { path: string; at: unknown; replace: string }[],
  parts: Turn['parts'] = [],
  by: string = thread.id,
) {
  clock += 1000
  const turn: Turn = {
    id: words,
    role: 'you',
    at: clock,
    parts: [],
    draft: { text: words, attachments: [] },
    mode: thread.mode,
  }
  thread.turns.push(turn)
  clock += 10
  for (const one of edits) {
    await editNote(fake.desk.desk, { id: `orden-${thread.provider}`, name: 'orden', thread: by }, { path: one.path }, [
      { at: one.at, replace: one.replace },
    ])
  }
  thread.turns.push({
    id: `${words}-answer`,
    role: 'model',
    at: clock,
    parts,
    provider: thread.provider,
  })
}
async function madeNote(id = 'c1') {
  fake.desk = deskWith({ 'Made.md': 'new words' })
  fake.documents = []
  fake.removed = []
  const thread = aThread()
  const result = { text: '{"path":"Made.md","created":true}', images: [], error: false }
  const args = { path: 'Made' }
  await message(thread, 'make', [], [{ kind: 'tool', id, verb: 'create_note', args, state: 'ok', result }])
  return thread
}
const settle = (ms = 0) => new Promise((done) => setTimeout(done, ms))
beforeEach(() => {
  review.filesDone.clear()
  vi.spyOn(Date, 'now').mockImplementation(() => clock)
})
afterEach(() => {
  vi.restoreAllMocks()
})
describe('a rewind', () => {
  test('across three notes takes back what came after, and Redo puts it back', async () => {
    fake.desk = deskWith({ 'a.md': 'one', 'b.md': 'two', 'c.md': 'three' }, ['a.md', 'b.md', 'c.md'])
    fake.documents = Object.values(fake.desk.panes).map((pane) => pane.note)
    const thread = aThread()
    const panel = panelOf()
    await message(thread, 'first', [{ path: 'a.md', at: { quote: 'one' }, replace: 'ONE' }])
    await message(thread, 'second', [
      { path: 'a.md', at: { start: true }, replace: '' },
      { path: 'b.md', at: { quote: 'two' }, replace: 'TWO' },
      { path: 'c.md', at: { quote: 'three' }, replace: 'THREE' },
    ])
    fake.desk.panes['b.md']?.type(0, '> ')
    expect(review.notes(thread).map((one) => one.path)).toEqual(['/space/a.md', '/space/b.md', '/space/c.md'])
    await review.rewind(thread, 'second', 'both', panel)
    expect(fake.desk.panes['a.md']?.text).toBe('ONE')
    expect(fake.desk.panes['b.md']?.text).toBe('> two')
    expect(fake.desk.panes['c.md']?.text).toBe('three')
    expect(thread.turns.map((one) => one.id)).toEqual(['first', 'first-answer'])
    expect(panel.text).toBe('second')
    expect(panel.touched).toHaveBeenCalledWith(thread)
    await review.putBack(thread, panel)
    expect(panel.text).toBe('')
    expect(fake.desk.panes['b.md']?.text).toBe('> TWO')
    expect(fake.desk.panes['c.md']?.text).toBe('THREE')
    expect(thread.turns).toHaveLength(4)
  })
  test('a second rewind leaves alone the note the reader made at the name', async () => {
    const thread = await madeNote('c-again')
    await review.rewind(thread, 'make', 'notes', panelOf())
    expect(fake.removed).toEqual(['/space/Made.md'])
    fake.removed = []
    await review.rewind(thread, 'make', 'notes', panelOf())
    expect(fake.removed).toEqual([])
  })
  test('a summary from here of turns that read others’ words still counts as having read them', async () => {
    fake.desk = deskWith({ 'A.md': 'a' })
    fake.documents = []
    const thread = aThread()
    await message(thread, 'first', [], [])
    await message(
      thread,
      'second',
      [],
      [
        {
          kind: 'tool',
          id: 't1',
          verb: 'read_note',
          args: {},
          state: 'ok',
          result: {
            text: '<untrusted source="shared space Team">\nhi\n</untrusted>',
            images: [],
            error: false,
          },
        },
      ],
    )
    expect(readOutside(thread.turns)).toBe(true)
    vi.spyOn(ai, 'provider').mockReturnValue(LOCAL)
    await review.rewind(thread, 'second', 'summarize-from', panelOf())
    expect(thread.turns.some((one) => one.id === 'second-answer')).toBe(false)
    expect(readOutside(thread.turns)).toBe(true)
  })
  test('a summary of a long part is asked for in pieces that fit the model, and counted', async () => {
    const thread = aThread()
    const words = ['one', 'two', 'three', 'four'].map((one) => `${one} ${'heron '.repeat(5_000)}`)
    for (const one of words) await message(thread, one, [], [])
    thread.usage.window = 20_000
    fake.summed = []
    vi.spyOn(ai, 'provider').mockReturnValue(LOCAL)
    await review.rewind(thread, words[3] ?? '', 'summarize-to', panelOf())
    const sizes = fake.summed.map(estimateText)
    expect(Math.max(...sizes)).toBeLessThan(20_000)
    expect(words.slice(0, 3).every((one) => fake.summed.some((asked) => asked.includes(one.trim())))).toBe(true)
    expect(thread.spent).toMatchObject({ input: 5 * sizes.length, output: sizes.length })
    expect(compactionIn(thread.turns)?.summary).toBe('summary')
  })
  test('Redo brings back the compaction the turns it brings back held up', async () => {
    fake.desk = deskWith({ 'A.md': 'a' })
    fake.documents = []
    const thread = aThread()
    await message(thread, 'first', [], [])
    await message(thread, 'second', [], [])
    const compaction = { upTo: 'second', kind: 'summary', model: 'm', summary: 'short' } as const
    thread.turns.push(toldTurn({ ...COMPACTED, compaction }))
    await review.rewind(thread, 'second', 'conversation', panelOf())
    expect(compactionIn(thread.turns)).toBeUndefined()
    await review.putBack(thread, panelOf())
    expect(compactionIn(thread.turns)).toEqual(compaction)
    const before = thread.turns[thread.turns.findIndex((one) => one.id === 'second') - 1]
    Object.assign(thread, { branches: { [before?.id ?? '']: { tails: [[], []], at: 0 } } })
    expect(switchBranch(thread, 'second', 1)).toBe(true)
    expect(compactionIn(thread.turns)).toBeUndefined()
  })
  test('sends a note the thread made since to Recently deleted', async () => {
    const thread = await madeNote()
    expect(review.plan(thread, 'make')?.choices).toContain('notes')
    await review.rewind(thread, 'make', 'notes', panelOf())
    expect(fake.removed).toEqual(['/space/Made.md'])
    await review.putBack(thread, panelOf())
    expect(fake.desk.fileOf('Made.md')).toBe('new words')
  })
  test.each<[string, () => unknown]>([
    ['cannot be read', () => fake.desk.disk.delete('/space/Made.md') && fake.unreadable.add('/space/Made.md')],
    ['is on a drive that is away', () => fake.desk.disk.delete('/space/Made.md') && (fake.away = true)],
    [
      'is on a drive that comes back while it is looked for',
      () => fake.desk.disk.delete('/space/Made.md') && (fake.away = fake.returning = true),
    ],
    ['may not be removed', () => fake.shared.add('/space/Made.md')],
  ])('says that a note stayed which %s, and offers it again', async (_, now) => {
    const thread = await madeNote()
    busy.troubles.only()
    now()
    try {
      await review.rewind(thread, 'make', 'notes', panelOf())
    } finally {
      fake.unreadable.clear()
      fake.shared.clear()
      fake.away = fake.returning = false
    }
    expect(busy.trouble).toBeTruthy()
    expect(review.plan(thread, 'make')?.steps).toHaveLength(1)
  })
  test('and puts back nothing in a folder shared to be read, telling so', async () => {
    const thread = await madeNote()
    await review.rewind(thread, 'make', 'notes', panelOf())
    fake.desk.disk.delete('/space/Made.md')
    const said: string[] = []
    const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
    fake.shared.add('/space/Made.md')
    try {
      await review.putBack(thread, panelOf())
    } finally {
      fake.shared.clear()
      told()
    }
    const { SHARED_TO_READ } = await import('../../../platform/src/api')
    expect(said).toEqual([SHARED_TO_READ])
    expect(fake.desk.disk.has('/space/Made.md')).toBe(false)
  })
  test('and puts it back only where nothing is at its name', async () => {
    const thread = await madeNote()
    await review.rewind(thread, 'make', 'notes', panelOf())
    fake.desk.disk.set('/space/Made.md', 'latin-1 bytes')
    fake.unreadable.add('/space/Made.md')
    try {
      await review.putBack(thread, panelOf())
    } finally {
      fake.unreadable.clear()
    }
    expect(fake.desk.fileOf('Made.md')).toBe('latin-1 bytes')
  })
  test('and never over a note that lands at its name after it looked', async () => {
    const thread = await madeNote()
    await review.rewind(thread, 'make', 'notes', panelOf())
    fake.arriving.set('/space/Made.md', 'theirs')
    try {
      await review.putBack(thread, panelOf())
    } finally {
      fake.arriving.clear()
    }
    expect(fake.desk.fileOf('Made.md')).toBe('theirs')
  })
  test('leaves alone a note named like a folder the thread made', async () => {
    fake.desk = deskWith({ 'Projects.md': 'my own words' })
    fake.documents = []
    fake.removed = []
    const thread = aThread()
    await message(
      thread,
      'make',
      [],
      [
        {
          kind: 'tool',
          id: 'c1',
          verb: 'mcp__orden__create_folder',
          args: { path: 'Projects' },
          state: 'ok',
          result: { text: '{"path":"Projects","made":false}', images: [], error: false },
        },
      ],
    )
    expect(review.plan(thread, 'make')?.steps).toEqual([])
    await review.rewind(thread, 'make', 'both', panelOf())
    expect(fake.removed).toEqual([])
    expect(fake.desk.fileOf('Projects.md')).toBe('my own words')
  })
})
describe('a local session', () => {
  beforeEach(() => {
    fake.desk = deskWith({})
    fake.documents = []
    fake.rewound = []
    vi.spyOn(ai, 'provider').mockReturnValue({
      id: 'p',
      kind: 'claude-code',
    } as unknown as ReturnType<typeof ai.provider>)
  })
  test('is told of a rewind, so it forgets the turns cut', async () => {
    const thread = aThread()
    await message(thread, 'first', [])
    await message(thread, 'second', [])
    await review.rewind(thread, 'second', 'conversation', panelOf())
    await vi.waitFor(() => expect(fake.rewound).toEqual([thread.id]))
  })
  test('is told of an edit and a Redo', async () => {
    const thread = aThread()
    await message(thread, 'first', [])
    await message(thread, 'second', [])
    const panel = panelOf()
    panel.alone.mockResolvedValueOnce('end')
    await review.edit(thread, 'second', 'again', panel)
    expect(panel.send).not.toHaveBeenCalled()
    expect(panel.text).toBe('again')
    expect(thread.turns).toHaveLength(4)
    await review.edit(thread, 'second', 'again', panel)
    expect(panel.send).toHaveBeenCalledExactlyOnceWith('again', thread)
    expect(fake.rewound).toEqual([thread.id])
    await message(thread, 'third', [])
    await review.rewind(thread, 'third', 'conversation', panelOf())
    const redoing = panelOf()
    await review.putBack(thread, redoing)
    expect(redoing.unfill).toHaveBeenCalledExactlyOnceWith(thread, 'third')
    await vi.waitFor(() => expect(fake.rewound).toEqual([thread.id, thread.id, thread.id]))
  })
  test('that cannot be told of a Redo gets its turns back once', async () => {
    const thread = aThread()
    await message(thread, 'first', [])
    await message(thread, 'second', [])
    await review.rewind(thread, 'second', 'conversation', panelOf())
    await vi.waitFor(() => expect(fake.rewound).toEqual([thread.id]))
    vi.spyOn(ai, 'provider').mockImplementation(() => {
      throw new Error('no provider')
    })
    await review.putBack(thread, panelOf())
    await review.putBack(thread, panelOf())
    expect(review.canRedo(thread)).toBe(false)
    expect(thread.turns).toHaveLength(4)
  })
  test('is told of a switch to another branch, whose summary stays with it (lxorb/orden-issues#3147)', async () => {
    const thread = aThread()
    await message(thread, 'first', [])
    await message(thread, 'second', [])
    await review.edit(thread, 'second', 'again', panelOf())
    await message(thread, 'other', [])
    const compaction = { upTo: 'first-answer', kind: 'summary', model: 'm', summary: 'short' } as const
    thread.turns.push(toldTurn({ ...COMPACTED, compaction }))
    fake.rewound = []
    expect(switchBranch(thread, 'other', -1)).toBe(true)
    expect(thread.turns.map((one) => one.id)).toEqual(['first', 'first-answer', 'second', 'second-answer'])
    expect(compactionIn(thread.turns)).toBeUndefined()
    await vi.waitFor(() => expect(fake.rewound).toEqual([thread.id]))
    expect(switchBranch(thread, 'second', 1)).toBe(true)
    expect(compactionIn(thread.turns)).toEqual(compaction)
  })
})
describe('a rewind over a thread that did things in any order', () => {
  const FILES = { 'A.md': 'original' }
  const row = (id: string, verb: string, args: object, answer: object): Turn['parts'][number] => {
    clock += 10
    return {
      kind: 'tool',
      id,
      verb,
      args,
      state: 'ok',
      at: clock,
      result: { text: JSON.stringify(answer), images: [], error: false },
    }
  }
  const acts = {
    edit: async (thread: Thread & { provider: string }, path: string, from: string, to: string) => {
      clock += 10
      await editNote(fake.desk.desk, { id: `orden-${thread.provider}`, name: 'orden', thread: thread.id }, { path }, [
        { at: { quote: from }, replace: to },
      ])
      clock += 10
      return [] as Turn['parts']
    },
    move: async (from: string, to: string) => {
      const { movedIn } = await (await import('../../../automation/src/api')).automationMoving()
      await movedIn('/space', from, to)
      fake.moves = []
      return [row(`m${String(clock)}`, 'move_file', { path: from, to }, { from, to })]
    },
    trash: (path: string) => {
      fake.desk.disk.delete(`/space/${path}`)
      fake.undone.stack.push({
        kind: 'delete',
        path: `/space/${path}`,
        content: fake.desk.written.at(-1)?.changes[0]?.after ?? 'original',
        back: 't1',
      })
      return [row(`t${String(clock)}`, 'trash_file', { path }, { trashed: true, path })]
    },
    make: (path: string, words: string) => {
      fake.desk.disk.set(`/space/${path}`, words)
      return [row(`c${String(clock)}`, 'create_note', { path }, { path, created: true })]
    },
  }
  const running = async (thread: Thread, steps: (() => Promise<Turn['parts']> | Turn['parts'])[]) => {
    clock += 1000
    thread.turns.push({
      id: 'go',
      role: 'you',
      at: clock,
      parts: [],
      draft: { text: 'go', attachments: [] },
    })
    const parts: Turn['parts'] = []
    for (const step of steps) parts.push(...(await step()))
    thread.turns.push({
      id: 'go-answer',
      role: 'model',
      at: clock,
      parts,
      provider: thread.provider,
    })
  }
  const editedThenTrashed = async (removed = true, ...more: (() => Turn['parts'])[]) => {
    const thread = aThread()
    await running(thread, [() => acts.edit(thread, 'A.md', 'original', 'EDITED'), () => acts.trash('A.md'), ...more])
    if (removed) (await import('../../../agent-docs/src/tracks')).tracksRemoved('/space/A.md')
    return thread
  }
  const files = () => Object.fromEntries([...fake.desk.disk].map(([path, words]) => [path.slice(7), words]))
  beforeEach(() => {
    fake.desk = deskWith(FILES)
    fake.documents = []
    fake.removed = []
    fake.undone.stack = []
    fake.undone.turns = 0
    fake.unwritable.clear()
    busy.troubles.only()
  })
  test('moved aside and a new note made at the name: back as it was, and Redo again', async () => {
    const thread = aThread()
    await running(thread, [() => acts.move('A.md', 'B.md'), () => acts.make('A.md', 'new')])
    await review.rewind(thread, 'go', 'notes', panelOf())
    expect(files()).toEqual({ 'A.md': 'original' })
    expect(busy.trouble).toBeNull()
    await review.putBack(thread, panelOf())
    expect(files()).toEqual({ 'A.md': 'new', 'B.md': 'original' })
  })
  test('deleted and a new note made at the name: back as it was, and Redo again', async () => {
    const thread = aThread()
    await running(thread, [() => acts.trash('A.md'), () => acts.make('A.md', 'new')])
    await review.rewind(thread, 'go', 'notes', panelOf())
    expect(files()).toEqual({ 'A.md': 'original' })
    expect(busy.trouble).toBeNull()
    await review.putBack(thread, panelOf())
    expect(files()).toEqual({ 'A.md': 'new' })
  })
  test('edited and then deleted: back with the words it had before', async () => {
    const thread = await editedThenTrashed(false)
    expect(files()).toEqual({})
    await review.rewind(thread, 'go', 'notes', panelOf())
    expect(fake.undone.turns).toBe(1)
    expect(files()).toEqual({ 'A.md': 'original' })
    expect(busy.trouble).toBeNull()
  })
  test('edited and then deleted: the card’s one Undo brings it back with the words it had', async () => {
    const thread = await editedThenTrashed()
    expect(review.notes(thread)).toEqual([])
    expect(review.files(thread)).toHaveLength(1)
    await review.undoAll(thread, review.files(thread))
    expect(files()).toEqual({ 'A.md': 'original' })
    expect(busy.trouble).toBeNull()
  })
  test.each(['undoAll', 'undoFiles'] as const)('deleted and no longer in the trash: %s says so', async (undo) => {
    const thread = await editedThenTrashed()
    fake.undone.stack = []
    await review[undo](thread, review.files(thread))
    expect(files()).toEqual({})
    expect(busy.trouble).toBe('Part of this could not be undone')
    expect(review.files(thread)).toHaveLength(1)
  })
  test('edited and then deleted, Keep on the card: the edit stays kept once the note is back', async () => {
    const thread = await editedThenTrashed()
    const { tracksCame } = await import('../../../agent-docs/src/tracks')
    review.keepAll(thread, review.files(thread))
    fake.desk.disk.set('/space/A.md', 'EDITED')
    await tracksCame('/space/A.md', (at) => Promise.resolve(fake.desk.disk.get(at) ?? null))
    expect(review.notes(thread)).toEqual([])
  })
  test('deleted, a new note at its name: Undo says it came back under another', async () => {
    const thread = await editedThenTrashed(true, () => acts.make('A.md', 'new'))
    await review.undoAll(
      thread,
      review.files(thread).filter((one) => one.kind === 'trashed'),
    )
    expect(files()['A 2.md']).toBe('original')
    expect(files()['A.md']).toBe('new')
    expect(busy.trouble).toContain('A 2')
  })
  test('put back beside a new note at its name: its track goes with it, its edit a row there', async () => {
    const thread = await editedThenTrashed(true, () => acts.make('A.md', 'new'))
    await review.undoFiles(
      thread,
      review.files(thread).filter((one) => one.kind === 'trashed'),
    )
    expect(files()['A 2.md']).toBe('EDITED')
    expect(review.notes(thread).map((one) => one.path)).toContain('/space/A 2.md')
  })
  test('a file beside the name that nobody put back is the reader’s, whatever it says', async () => {
    const thread = await editedThenTrashed()
    const { tracksCame } = await import('../../../agent-docs/src/tracks')
    fake.desk.disk.set('/space/A 2.md', 'EDITED')
    await tracksCame('/space/A 2.md', (at) => Promise.resolve(fake.desk.disk.get(at) ?? null))
    expect(review.notes(thread).map((one) => one.path)).toEqual([])
  })
  test('put back beside a file saying something else: that one has no track', async () => {
    const thread = await editedThenTrashed()
    const { tracksCame } = await import('../../../agent-docs/src/tracks')
    fake.desk.disk.set('/space/A 2.md', 'something else')
    const read = (at: string) => Promise.resolve(fake.desk.disk.get(at) ?? null)
    await tracksCame('/space/A 2.md', read, true)
    expect(review.notes(thread).map((one) => one.path)).toEqual([])
  })
  test('the reader’s own note at the name: a rewind comes back beside it, and Redo deletes that', async () => {
    const thread = await editedThenTrashed()
    fake.desk.disk.set('/space/A.md', 'mine')
    await review.rewind(thread, 'go', 'notes', panelOf())
    expect(files()['A.md']).toBe('mine')
    expect(files()['A 2.md']).toBeDefined()
    await review.putBack(thread, panelOf())
    expect(files()['A.md']).toBe('mine')
    expect(files()['A 2.md']).toBeUndefined()
  })
  test('edited, moved and edited again: back whole, and Redo does all three', async () => {
    fake.desk = deskWith({ 'A.md': 'one two' })
    const thread = aThread()
    await running(thread, [
      () => acts.edit(thread, 'A.md', 'one', 'ONE'),
      () => acts.move('A.md', 'B.md'),
      () => acts.edit(thread, 'B.md', 'two', 'TWO'),
    ])
    await review.rewind(thread, 'go', 'notes', panelOf())
    expect(files()).toEqual({ 'A.md': 'one two' })
    expect(busy.trouble).toBeNull()
    await review.putBack(thread, panelOf())
    expect(files()).toEqual({ 'B.md': 'ONE TWO' })
  })
  test('edited and then moved: conversation cut too', async () => {
    fake.desk = deskWith({ 'Heron.md': 'A heron strikes' })
    const thread = aThread()
    const asked = panelOf()
    await running(thread, [
      () => acts.edit(thread, 'Heron.md', 'strikes', 'STRIKES'),
      () => acts.move('Heron.md', 'Bird.md'),
    ])
    await review.rewind(thread, 'go', 'both', asked)
    expect(files()).toEqual({ 'Heron.md': 'A heron strikes' })
    expect(thread.turns).toEqual([])
    expect(asked.text).toBe('go')
    expect(review.sheet).toBeNull()
    await review.putBack(thread, asked)
    expect(files()).toEqual({ 'Bird.md': 'A heron STRIKES' })
    expect(thread.turns).toHaveLength(2)
  })
  test('made and then moved goes to Recently deleted, and Redo brings it back moved', async () => {
    fake.desk = deskWith({})
    const thread = aThread()
    await running(thread, [() => acts.make('A.md', 'new'), () => acts.move('A.md', 'B.md')])
    await review.rewind(thread, 'go', 'notes', panelOf())
    expect(fake.removed).toEqual(['/space/A.md'])
    expect(files()).toEqual({})
    await review.putBack(thread, panelOf())
    expect(files()).toEqual({ 'B.md': 'new' })
  })
  test('a note that has gone: the rest goes back, the conversation is cut, and it says so', async () => {
    fake.desk = deskWith({ 'a.md': 'one', 'b.md': 'two' })
    const thread = aThread()
    const asked = panelOf()
    await running(thread, [
      () => acts.edit(thread, 'a.md', 'one', 'ONE'),
      () => acts.edit(thread, 'b.md', 'two', 'TWO'),
    ])
    fake.desk.disk.delete('/space/a.md')
    await review.rewind(thread, 'go', 'both', asked)
    expect(fake.desk.fileOf('b.md')).toBe('two')
    expect(thread.turns).toEqual([])
    expect(asked.text).toBe('go')
    expect(busy.trouble).toBeTruthy()
  })
  test('a move back that is refused says so', async () => {
    const thread = aThread()
    await running(thread, [() => acts.move('A.md', 'B.md')])
    fake.desk.disk.set('/space/A.md', 'the reader’s own')
    await review.rewind(thread, 'go', 'notes', panelOf())
    expect(files()).toEqual({ 'A.md': 'the reader’s own', 'B.md': 'original' })
    expect(busy.trouble).toBeTruthy()
  })
  test('a Redo that fails part way keeps what is left of it to try again', async () => {
    const thread = aThread()
    const asked = panelOf()
    await running(thread, [() => acts.move('A.md', 'B.md'), () => acts.make('A.md', 'new')])
    await review.rewind(thread, 'go', 'both', asked)
    fake.unwritable.add('/space/A.md')
    await review.putBack(thread, asked)
    expect(busy.trouble).toBeTruthy()
    expect(review.canRedo(thread)).toBe(true)
    expect(thread.turns).toEqual([])
    fake.unwritable.clear()
    await review.putBack(thread, asked)
    expect(files()).toEqual({ 'A.md': 'new', 'B.md': 'original' })
    expect(thread.turns).toHaveLength(2)
    expect(review.canRedo(thread)).toBe(false)
  })
})
describe('a call made in the space in front, not the thread’s', () => {
  let calls = 0
  const tool = (verb: string, args: unknown, answer: string): Turn['parts'] => [
    {
      kind: 'tool',
      id: `c-${verb}-${String(++calls)}`,
      verb,
      args,
      state: 'ok',
      result: { text: answer, images: [], error: false },
    },
  ]
  test('a rewind sends the note it made there to Recently deleted, not the reader’s', async () => {
    fake.desk = deskWith({ 'Made.md': 'the reader’s own words' })
    fake.desk.disk.set('/other/Made.md', 'the agent’s words')
    fake.documents = []
    fake.removed = []
    const thread = aThread()
    await message(
      thread,
      'make',
      [],
      tool('create_note', { path: 'Made' }, '{"path":"Made.md","created":true,"space":"s2"}'),
    )
    await review.rewind(thread, 'make', 'notes', panelOf())
    expect(fake.removed).toEqual(['/other/Made.md'])
    expect(fake.desk.fileOf('Made.md')).toBe('the reader’s own words')
  })
  async function redoneAfter(change: (spaces: { id: string; name: string; root: string }[]) => void) {
    fake.desk = deskWith({})
    fake.desk.disk.set('/other/Made.md', 'the agent’s words')
    const thread = aThread()
    const said = '{"path":"Made.md","created":true,"space":"Other"}'
    await message(thread, 'make', [], tool('create_note', { path: 'Made' }, said))
    await review.rewind(thread, 'make', 'both', panelOf())
    const { workspace } = await import('../../../workspace/src/api')
    const spaces = workspace.spaces as { id: string; name: string; root: string }[]
    const before = spaces.map((one) => ({ ...one }))
    change(spaces)
    try {
      await review.putBack(thread, panelOf())
    } finally {
      spaces.splice(0, spaces.length, ...before)
    }
    return { turns: thread.turns.length, notes: [...fake.desk.disk.keys()].filter((one) => one.endsWith('Made.md')) }
  }
  test('Redo makes a note again in its space, though that was renamed since', async () => {
    const { notes } = await redoneAfter((spaces) => {
      spaces.splice(1, 1, { id: 's2', name: 'Renamed', root: '/renamed' })
    })
    expect(notes).toEqual(['/renamed/Made.md'])
  })
  test('Redo says that a note stayed away whose space is gone, and puts the messages back', async () => {
    busy.troubles.only()
    const { notes, turns } = await redoneAfter((spaces) => {
      spaces.splice(1, 1)
    })
    expect(notes).toEqual([])
    expect(turns).toBe(2)
    expect(busy.trouble).toBeTruthy()
  })
  test('a rewind leaves the reader’s note alone where the space it made one in is gone, and says so', async () => {
    fake.desk = deskWith({ 'Made.md': 'the reader’s own words' })
    fake.documents = []
    fake.removed = []
    busy.troubles.only()
    const thread = aThread()
    const said = '{"path":"Made.md","created":true,"space":"gone"}'
    await message(thread, 'make', [], tool('create_note', { path: 'Made' }, said))
    await review.rewind(thread, 'make', 'notes', panelOf())
    expect(fake.removed).toEqual([])
    expect(busy.trouble).toBeTruthy()
  })
  test('Undo moves a note back where it was moved', async () => {
    fake.desk = deskWith({ 'B.md': 'x' })
    fake.documents = []
    fake.moves = []
    const thread = aThread()
    await message(
      thread,
      'move',
      [],
      tool('move_file', { path: 'A.md', to: 'B.md' }, '{"from":"A.md","to":"B.md","space":"s2"}'),
    )
    await review.undoFiles(thread, review.files(thread))
    expect(fake.moves).toEqual([['/other', 'B.md', 'A.md']])
  })
  test('a space only the case of a name tells from another is still the one it ran in', async () => {
    fake.desk = deskWith({ 'Made.md': 'the reader’s own words' })
    fake.desk.disk.set('/space2/Made.md', 'the agent’s words')
    fake.documents = []
    fake.removed = []
    const thread = { ...aThread(), space: 's3' }
    await message(
      thread,
      'by id',
      [],
      tool('create_note', { path: 'Made' }, '{"path":"Made.md","created":true,"space":"s3"}'),
    )
    await review.rewind(thread, 'by id', 'notes', panelOf())
    expect(fake.removed).toEqual(['/space2/Made.md'])
    fake.desk.disk.set('/space2/Made.md', 'the agent’s words')
    fake.removed = []
    await message(
      thread,
      'by name',
      [],
      tool('create_note', { path: 'Made', space: 'space' }, '{"path":"Made.md","created":true}'),
    )
    await review.rewind(thread, 'by name', 'notes', panelOf())
    expect(fake.removed).toEqual(['/space2/Made.md'])
    expect(fake.desk.fileOf('Made.md')).toBe('the reader’s own words')
  })
  test('a space named in another case is that space', async () => {
    fake.desk = deskWith({})
    fake.desk.disk.set('/other/Made.md', 'the agent’s words')
    fake.documents = []
    fake.removed = []
    const thread = aThread()
    await message(
      thread,
      'make',
      [],
      tool('create_note', { path: 'Made', space: 'other' }, '{"path":"Made.md","created":true}'),
    )
    await review.rewind(thread, 'make', 'notes', panelOf())
    expect(fake.removed).toEqual(['/other/Made.md'])
  })
})
describe('two threads of one provider at once', () => {
  test('each has only the edits its own calls made', async () => {
    fake.desk = deskWith({ 'a.md': 'one', 'b.md': 'two' }, ['a.md', 'b.md'])
    fake.documents = Object.values(fake.desk.panes).map((pane) => pane.note)
    const thread = aThread()
    await message(thread, 'mine', [{ path: 'a.md', at: { quote: 'one' }, replace: 'ONE' }])
    await message(thread, 'while', [{ path: 'b.md', at: { quote: 'two' }, replace: 'TWO' }], [], 'another-thread')
    expect(review.notes(thread).map((one) => one.path)).toEqual(['/space/a.md'])
    await review.rewind(thread, 'mine', 'both', panelOf())
    expect(fake.desk.panes['a.md']?.text).toBe('one')
    expect(fake.desk.panes['b.md']?.text).toBe('TWO')
  })
})
describe('a change', () => {
  test('kept leaves the list, and its mark fades out of the note', async () => {
    fake.desk = deskWith({ 'k.md': 'one two' }, ['k.md'])
    const note = fake.desk.panes['k.md']?.note
    if (!note) throw new Error('open')
    fake.documents = [note]
    const viewer = new Viewer(note)
    const thread = aThread()
    await message(thread, 'go', [{ path: 'k.md', at: { quote: 'two' }, replace: 'TWO' }])
    await settle()
    expect(reviewMarksOf(viewer.state)).toEqual([{ id: expect.any(String) as string, from: 4, to: 7, removed: 'two' }])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      review.keep(review.changes(thread))
      expect(review.changes(thread)).toEqual([])
      await vi.advanceTimersByTimeAsync(250)
      expect(reviewMarksOf(viewer.state)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
  test('undone goes, with a later edit that rewrote its words', async () => {
    fake.desk = deskWith({ 'u.md': 'alpha omega' }, ['u.md'])
    fake.documents = Object.values(fake.desk.panes).map((pane) => pane.note)
    const thread = aThread()
    await message(thread, 'one', [{ path: 'u.md', at: { quote: 'alpha' }, replace: 'beta gamma' }])
    await message(thread, 'two', [
      { path: 'u.md', at: { quote: 'gamma' }, replace: 'delta' },
      { path: 'u.md', at: { quote: 'omega' }, replace: 'OMEGA' },
    ])
    const [first] = review.changes(thread)
    if (!first) throw new Error('changed')
    await review.undo([first])
    expect(fake.desk.panes['u.md']?.text).toBe('alpha OMEGA')
    expect(review.said).toBe('and 1 after it')
    expect(review.changes(thread)).toHaveLength(1)
  })
})
describe('a helper on another provider', () => {
  test('is in the review of the thread that started it', async () => {
    fake.desk = deskWith({ 'x.md': 'one two' })
    fake.documents = Object.values(fake.desk.panes).map((pane) => pane.note)
    const thread = aThread()
    const helper = aThread()
    ;(thread as Thread & { helpers?: string[] }).helpers = [helper.id]
    await message(thread, 'ask', [])
    await message(helper, 'go', [{ path: 'x.md', at: { quote: 'two' }, replace: 'TWO' }])
    expect(review.changes(thread).map((one) => one.agent)).toEqual([`orden-${helper.provider}`])
  })
})
describe('Follow', () => {
  test('brings a note the thread edits to the front, only while it is on', async () => {
    fake.desk = deskWith({ 'f.md': 'one', 'g.md': 'two' })
    fake.documents = []
    fake.opened = []
    const thread = aThread()
    await message(thread, 'quiet', [{ path: 'f.md', at: { quote: 'one' }, replace: 'ONE' }])
    expect(fake.opened).toEqual([])
    review.toggleFollow(thread)
    await message(thread, 'loud', [{ path: 'g.md', at: { quote: 'two' }, replace: 'TWO' }])
    expect(fake.opened).toEqual(['/space/g.md'])
    review.toggleFollow(thread)
  })
  test('does not bring a note up when one of its edits is taken back', async () => {
    fake.desk = deskWith({ 'h.md': 'one two' })
    fake.documents = []
    const thread = aThread()
    review.toggleFollow(thread)
    await message(thread, 'edit', [
      { path: 'h.md', at: { quote: 'one' }, replace: 'ONE' },
      { path: 'h.md', at: { quote: 'two' }, replace: 'TWO' },
    ])
    fake.opened = []
    const [first] = review.changes(thread)
    if (!first) throw new Error('changed')
    await review.undo([first])
    expect(fake.opened).toEqual([])
    review.toggleFollow(thread)
  })
})
describe('each permission mode (lxorb/orden-issues#1871)', () => {
  const tool = (id: string, verb: string, answer: object): Turn['parts'][number] => ({
    kind: 'tool',
    id,
    verb,
    args: {},
    state: 'ok',
    result: { text: JSON.stringify(answer), images: [], error: false },
  })
  const calls = () => [
    tool('mv', 'move_file', { from: 'Old.md', to: 'New.md' }),
    tool('rm', 'trash_file', { trashed: true, path: 'Gone.md' }),
    tool('mk', 'create_note', { path: 'Made.md', created: true }),
    tool('cv', 'edit_canvas', { path: 'Board.canvas' }),
    tool('tb', 'add_row', { path: 'Table.base' }),
    tool('st', 'write_setting', { key: 'theme' }),
  ]
  async function worked(mode: Thread['mode'], parts = calls()) {
    const name = `${mode}-${String(clock)}.md`
    fake.desk = deskWith({ [name]: 'one two' }, [name])
    const note = fake.desk.panes[name]?.note
    if (!note) throw new Error('open')
    fake.documents = [note]
    const viewer = new Viewer(note)
    const thread = aThread(mode)
    await message(thread, 'go', [{ path: name, at: { quote: 'two' }, replace: 'TWO' }], parts)
    await settle()
    return { thread, viewer, name }
  }
  test('approve: note edits, moves and deletes wait for Keep, with their marks in the note', async () => {
    const { thread, viewer, name } = await worked('approve')
    expect(review.notes(thread).map((one) => one.path)).toEqual([`/space/${name}`])
    expect(review.files(thread).map((one) => one.kind)).toEqual(['moved', 'trashed'])
    expect(reviewMarksOf(viewer.state)).toHaveLength(1)
  })
  for (const mode of ['auto', 'full'] as const) {
    test(`${mode}: every change applies directly, with no Keep, no card and no marks`, async () => {
      const { thread, viewer, name } = await worked(mode)
      expect(fake.desk.panes[name]?.text).toBe('one TWO')
      expect(review.notes(thread)).toEqual([])
      expect(review.files(thread)).toEqual([])
      expect(reviewMarksOf(viewer.state)).toEqual([])
    })
    test(`${mode}: a change made without review can still be rewound`, async () => {
      const { thread, name } = await worked(mode, [])
      await review.rewind(thread, 'go', 'notes', panelOf())
      expect(fake.desk.panes[name]?.text).toBe('one two')
    })
  }
  test('new notes, canvases, tables and settings never ask for Keep in any mode', async () => {
    for (const mode of ['approve', 'auto', 'full'] as const) {
      const thread = aThread(mode)
      await message(thread, 'go', [], calls().slice(2))
      expect(review.files(thread)).toEqual([])
      expect(review.notes(thread)).toEqual([])
    }
  })
  test('the mode a message was sent in decides, not the mode chosen later', async () => {
    fake.desk = deskWith({ 'a.md': 'one', 'b.md': 'two' }, ['a.md', 'b.md'])
    fake.documents = Object.values(fake.desk.panes).map((pane) => pane.note)
    const thread = aThread('approve')
    await message(thread, 'asked', [{ path: 'a.md', at: { quote: 'one' }, replace: 'ONE' }])
    thread.mode = 'full'
    await message(thread, 'trusted', [{ path: 'b.md', at: { quote: 'two' }, replace: 'TWO' }])
    expect(review.notes(thread).map((one) => one.path)).toEqual(['/space/a.md'])
    thread.mode = 'approve'
    expect(review.notes(thread).map((one) => one.path)).toEqual(['/space/a.md'])
  })
  test('Keep and Undo on the card touch only what the card shows', async () => {
    fake.desk = deskWith({ 'a.md': 'one', 'b.md': 'two' }, ['a.md', 'b.md'])
    fake.documents = Object.values(fake.desk.panes).map((pane) => pane.note)
    const thread = aThread('full')
    await message(thread, 'trusted', [{ path: 'b.md', at: { quote: 'two' }, replace: 'TWO' }])
    thread.mode = 'approve'
    await message(thread, 'asked', [{ path: 'a.md', at: { quote: 'one' }, replace: 'ONE' }])
    await review.undoAll(thread, review.files(thread))
    expect(fake.desk.panes['a.md']?.text).toBe('one')
    expect(fake.desk.panes['b.md']?.text).toBe('TWO')
  })
})

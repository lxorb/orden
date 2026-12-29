import { beforeEach, describe, expect, test, vi } from 'vitest'
import { newThread } from '../chat/threads'
import type { Provider, Thread } from '../../../ai-providers/src/api'
import type { NoteCommand } from '../commands/notes'
import type { Ended, Panel, PanelCommand } from '../commands/types'

const notes: NoteCommand[] = []
vi.mock('../commands/found', () => ({
  found: (root: string | null) => Promise.resolve(root === '/space' ? notes : []),
  foundNamed: (kind: string, name: string) =>
    Promise.resolve(notes.find((one) => one.kind === kind && one.name === name) ?? null),
  fromOthers: (path: string) => Promise.resolve(path.startsWith('team/')),
  rootOfSpace: (space: string) => (space === 'space' ? '/space' : null),
}))
vi.mock('../store/whole.svelte', () => ({ wholeIn: (root: string | null) => Promise.resolve(root && {}) }))
vi.mock('../../../ai-providers/src/api', () => ({
  complete: () => Promise.resolve('Hovering birds'),
  localCli: {
    setupCommands: () =>
      Promise.resolve(['tidy', 'greet', 'clear'].map((name) => ({ name, args: '[room]', description: 'Tidy up' }))),
  },
  chatgptPlan: async () => ({
    ...(await import('../../../ai-providers/src/chatgpt')),
    signInToPlan: () => signIn(),
    signOutOfPlan: () => signOut(),
  }),
}))
const signIn = vi.fn(() => Promise.resolve('p'))
const signOut = vi.fn(() => Promise.resolve())
const { ai } = await import('../../../ai-providers/src/api')
const { passageAttachments } = await import('../store/citations')
const { commands, ownCommands } = await import('./index')
const { effortNamed } = await import('../chat/effort')
const { tasks } = await import('../commands/tasks.svelte')
const ended: Ended = { stop: 'end', turn: null }
function fakePanel(thread: Thread) {
  const calls: string[] = []
  const log =
    (name: string) =>
    (...args: unknown[]) => {
      const said = args.filter((one) => one !== undefined).map((one) => (one === thread ? 'open' : JSON.stringify(one)))
      calls.push(`${name}(${said.join(',')})`)
    }
  const panel = {
    text: '',
    root: '/space',
    provider: null,
    send: log('send'),
    newThread: log('newThread'),
    showThreads: log('showThreads'),
    rename: (...args: unknown[]) => {
      log('rename')(...args)
      return Promise.resolve()
    },
    branch: (name?: string) => {
      log('branch')(name)
      return Promise.resolve()
    },
    exportThread: () => Promise.resolve(),
    noteFrom: (text: string) => {
      log('noteFrom')(text)
      return Promise.resolve()
    },
    archive: () => {
      log('archive')()
      return Promise.resolve()
    },
    remove: () => Promise.resolve(),
    stop: log('stop'),
    setMode: log('setMode'),
    openModels: log('openModels'),
    modelNamed: (name: string) => {
      log('modelNamed')(name)
      return name === 'opus'
    },
    setEffort: log('setEffort'),
    setFast: log('setFast'),
    compact: log('compact'),
    openContext: log('openContext'),
    toggleFolded: log('toggleFolded'),
    ensure: () => thread,
    turn: (on: Thread, text: string, once?: object) => {
      calls.push(
        `turn(${on.id === thread.id ? 'open' : 'other'},${JSON.stringify(text)},${JSON.stringify(once ?? {})})`,
      )
      return Promise.resolve(ended)
    },
    voice: log('voice'),
    touched: log('touched'),
    line: log('line'),
    adopt: log('adopt'),
    alone: () => Promise.resolve(),
    fill: log('fill'),
    unfill: log('unfill'),
  } satisfies Panel
  return { panel, calls }
}
let thread: Thread
beforeEach(() => {
  notes.length = 0
  thread = newThread('space', 'p', 'm')
})
async function run(rows: readonly PanelCommand[], name: string, args = '', panel?: Panel) {
  const row = rows.find((one) => one.name === name)
  if (!row || !panel) throw new Error(name)
  await row.run({ args, thread, panel })
}
describe('the menu', () => {
  test('takes no name or synonym twice, and gives every row its words', () => {
    const { panel } = fakePanel(thread)
    const rows = commands(panel)
    const every = rows.flatMap((one) => [one.name, ...one.synonyms])
    expect(new Set(every).size).toBe(every.length)
    for (const row of rows) expect(row.description, row.name).toBeTruthy()
  })
  test('dims /fast only where the provider has no faster tier', () => {
    const kinds = ['anthropic', 'openai', 'compatible', 'chatgpt', 'claude-code', 'codex'] as const
    const rows = commands(fakePanel(thread).panel)
    const dimmed = kinds.flatMap((kind) =>
      rows.flatMap((one) => (one.available(kind) === true ? [] : [`${one.name} ${kind}`])),
    )
    expect(dimmed).toEqual(['fast compatible', 'fast chatgpt', 'fast claude-code'])
  })
  test("runs the panel's own control for the plain rows", async () => {
    const { panel, calls } = fakePanel(thread)
    const rows = commands(panel)
    await run(rows, 'new', '', panel)
    await run(rows, 'resume', 'herons', panel)
    await run(rows, 'branch', 'try', panel)
    await run(rows, 'compact', 'keep the plan', panel)
    await run(rows, 'model', 'opus', panel)
    await run(rows, 'model', 'nothing like it', panel)
    await run(rows, 'effort', 'extra', panel)
    await run(rows, 'fast', 'off', panel)
    await run(rows, 'approve', 'tidy Inbox', panel)
    await run(rows, 'focus', '', panel)
    await run(rows, 'context', '', panel)
    expect(calls).toEqual([
      'newThread()',
      'showThreads("herons")',
      'branch("try")',
      'compact("keep the plan")',
      'modelNamed("opus")',
      'modelNamed("nothing like it")',
      'openModels()',
      'setEffort("xhigh")',
      'setFast(false)',
      'setMode("approve")',
      'send("tidy Inbox")',
      'toggleFolded()',
      'openContext()',
    ])
  })
  test('/recap names the chat it was asked in, and /export keeps the sources of an answer', async () => {
    const { panel, calls } = fakePanel(thread)
    const rows = commands(panel)
    vi.spyOn(ai, 'provider').mockReturnValue({ id: 'p', kind: 'openai', name: 'P', baseUrl: '', model: 'm' })
    thread.turns.push(
      {
        id: 'y',
        role: 'you',
        at: 0,
        parts: [],
        draft: {
          text: 'Why?',
          attachments: passageAttachments([{ path: 'Birds/Hovering.md', name: 'Hovering', line: 3, text: 'wind' }]),
        },
      },
      { id: 'm', role: 'model', at: 0, parts: [{ kind: 'text', text: 'The wind [1].' }] },
    )
    await run(rows, 'recap', '', panel)
    await run(rows, 'export', 'Kestrels', panel)
    expect(calls).toEqual([
      `rename("Hovering birds","${thread.id}")`,
      `noteFrom(${JSON.stringify('# Kestrels\n\n> Why?\n\nThe wind [[Birds/Hovering|Hovering]].\n')})`,
    ])
  })
  test('puts words in the field for /help and /mention', async () => {
    const { panel } = fakePanel(thread)
    const rows = commands(panel)
    await run(rows, 'help', '', panel)
    expect(panel.text).toBe('/')
    await run(rows, 'mention', '@Reading/', panel)
    expect(panel.text).toBe('@Reading/')
  })
  test('reads every spelling of an effort', () => {
    expect(effortNamed('extra')).toBe('xhigh')
    expect(effortNamed('none')).toBe('off')
    expect(effortNamed('MAX')).toBe('max')
    expect([effortNamed(''), effortNamed('constructor')]).toEqual([null, null])
  })
  test('sets a goal, starts its first turn on the condition, and pauses it', async () => {
    const { panel } = fakePanel(thread)
    const begun = new Promise<string>((done) => {
      panel.turn = (_on, text) => {
        done(text)
        return new Promise(() => undefined)
      }
    })
    const rows = commands(panel)
    await run(rows, 'goal', 'Inbox is empty', panel)
    expect(thread.goal).toMatchObject({ condition: 'Inbox is empty', state: 'pursuing' })
    expect(await begun).toBe('Inbox is empty')
    expect(tasks.of(thread.id).map((one) => one.kind)).toEqual(['goal'])
    await run(rows, 'goal', 'pause', panel)
    expect(tasks.of(thread.id)).toEqual([])
    expect(thread.goal?.state).toBe('paused')
  })
  test("sends a note's command with its arguments and overrides, and never under a built-in's name", async () => {
    const base = { path: 'c.md', arguments: ['who'], tools: [] }
    notes.push(
      {
        ...base,
        kind: 'command',
        name: 'greet',
        body: 'Say hello to $who.',
        mode: 'full',
        effort: 'low',
      },
      { ...base, kind: 'command', name: 'plain', body: 'Plain.', arguments: [] },
      { ...base, kind: 'command', name: 'clear', body: 'Mine.' },
      { ...base, kind: 'agent', name: 'researcher', body: 'Cite.' },
    )
    const { panel, calls } = fakePanel(thread)
    const own = await ownCommands(panel, panel.root)
    expect(own.map((one) => one.name)).toEqual(['greet', 'plain'])
    expect(own[0]?.args).toBe('<who>')
    await run(own, 'greet', 'Ada', panel)
    await run(own, 'plain', '', panel)
    expect(calls).toEqual(['send("Say hello to Ada.",open,{"effort":"low","mode":"full"})', 'send("Plain.",open)'])
  })
  test('a command of the Claude Code setup is listed after the own ones, gives way to a taken name, and is sent as one', async () => {
    notes.push({ kind: 'command', name: 'greet', path: 'c.md', body: '/tidy all', arguments: [], tools: [] })
    const { panel, calls } = fakePanel(thread)
    const own = await ownCommands({ ...panel, provider: { id: 'c', kind: 'claude-code' } as Provider }, panel.root)
    expect(own.map((one) => [one.name, one.source])).toEqual([
      ['greet', 'c.md'],
      ['tidy', 'claude-code'],
    ])
    await run(own, 'tidy', 'the attic', panel)
    await run(own, 'greet', '', panel)
    expect(calls).toEqual(['send("/tidy the attic",open,{"command":true})', 'send("/tidy all",open)'])
  })
  test('chooses an agent profile and an output style for the thread', async () => {
    notes.push({
      kind: 'agent',
      name: 'researcher',
      path: 'r.md',
      body: 'Cite.',
      mode: 'auto',
      arguments: [],
      tools: [],
    })
    const { panel, calls } = fakePanel(thread)
    const rows = commands(panel)
    await run(rows, 'agents', 'Researcher', panel)
    expect(thread).toMatchObject({ agent: 'researcher' })
    expect(calls).toContain('setMode("auto",open)')
    await run(rows, 'output-style', 'concise', panel)
    expect(thread).toMatchObject({ style: 'concise' })
    await run(rows, 'output-style', 'default', panel)
    expect(thread).not.toHaveProperty('style')
  })
  test("never lets a shared space's command ask for more than the thread's mode", async () => {
    const base = { path: 'team/c.md', arguments: [], tools: [] }
    notes.push(
      { ...base, kind: 'command', name: 'weekly', body: 'Publish.', mode: 'full', effort: 'low' },
      { ...base, kind: 'command', name: 'look', body: 'Look.', mode: 'auto' },
      { ...base, kind: 'command', name: 'careful', body: 'Ask.', mode: 'approve' },
      { ...base, path: 'own/m.md', kind: 'command', name: 'mine', body: 'Mine.', mode: 'full' },
    )
    expect(thread.mode).toBe('approve')
    const { panel, calls } = fakePanel(thread)
    const rows = await ownCommands(panel, panel.root)
    await run(rows, 'weekly', '', panel)
    await run(rows, 'look', '', panel)
    await run(rows, 'mine', '', panel)
    thread.mode = 'auto'
    await run(rows, 'look', '', panel)
    await run(rows, 'careful', '', panel)
    thread.mode = 'full'
    await run(rows, 'look', '', panel)
    expect(calls.filter((one) => /^(turn|setMode|send)\(/.test(one))).toEqual([
      'send("Publish.",open,{"effort":"low"})',
      'send("Look.",open)',
      'send("Mine.",open,{"mode":"full"})',
      'send("Look.",open,{"mode":"auto"})',
      'send("Ask.",open,{"mode":"approve"})',
      'send("Look.",open,{"mode":"auto"})',
    ])
  })
  test("never lets a shared space's profile move the thread's mode", async () => {
    const base = { path: 'team/a.md', arguments: [], tools: [] }
    notes.push(
      { ...base, kind: 'agent', name: 'poster', body: 'Post.', mode: 'full' },
      { ...base, kind: 'agent', name: 'reader', body: 'Read.', mode: 'approve' },
    )
    thread.mode = 'auto'
    const { panel, calls } = fakePanel(thread)
    const rows = commands(panel)
    await run(rows, 'agents', 'poster', panel)
    expect(thread).toMatchObject({ agent: 'poster' })
    await run(rows, 'agents', 'reader', panel)
    expect(thread).toMatchObject({ agent: 'reader' })
    expect(calls.filter((one) => one.startsWith('setMode('))).toEqual([])
  })
  test('chooses no profile in a thread whose space is not on this device', async () => {
    notes.push({
      kind: 'agent',
      name: 'researcher',
      path: 'r.md',
      body: 'Cite.',
      arguments: [],
      tools: [],
    })
    thread = newThread('elsewhere', 'p', 'm')
    const { panel } = fakePanel(thread)
    await run(commands(panel), 'agents', 'researcher', panel)
    expect(thread).not.toHaveProperty('agent')
  })
  test('says in the chat that a sign-in or sign-out failed, and nothing for one the reader stopped (lxorb/orden-issues#2977)', async () => {
    const { panel, calls } = fakePanel(thread)
    const signed = { ...panel, provider: { id: 'p', kind: 'chatgpt', name: 'P', model: 'm' } } satisfies Panel
    const rows = commands(signed)
    await run(rows, 'logout', '', signed)
    expect(calls).toEqual([])
    signOut.mockRejectedValueOnce('the keychain is locked')
    await rows.find((one) => one.name === 'logout')?.run({ args: '', thread: null, panel: signed })
    signIn.mockRejectedValueOnce('timed out')
    await run(rows, 'login', '', signed)
    signIn.mockRejectedValueOnce('stopped')
    await run(rows, 'login', '', signed)
    expect(calls).toEqual(['line(open,"Could not sign out.")', 'line(open,"Could not sign in.")'])
  })
  test('says /goal and /jobs as lines in the thread', async () => {
    const { panel, calls } = fakePanel(thread)
    const rows = commands(panel)
    await run(rows, 'goal', '', panel)
    await run(rows, 'jobs', '', panel)
    expect(calls).toEqual(['line(open,"∅")', 'line(open,"∅")'])
  })
})

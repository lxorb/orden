import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import type { Draft, Engine, EngineEvent, GoalTo, Thread } from '../../../ai-providers/src/chat/types'
import type { Asked } from '../chat/approvals'
import type { Provider } from '../../../ai-providers/src/providers'

class FakeChannel {
  onmessage: (value: unknown) => void = () => undefined
}
interface Open {
  id: string
  opening: Record<string, unknown>
  channel: FakeChannel
  said: Record<string, unknown>[]
  closed: boolean
}
let opened: Open[] = []
let answer: (open: Open, said: Record<string, unknown>) => string[] = () => []
let listed: unknown = null
const line = (channel: FakeChannel, text: string) => channel.onmessage({ kind: 'line', line: text })
async function fakeInvoke(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (command === 'ai_cli_models') return listed
  if (command === 'ai_cli_open') {
    opened.push({
      id: String(args.id),
      opening: args.opening as Record<string, unknown>,
      channel: args.output as FakeChannel,
      said: [],
      closed: false,
    })
    return null
  }
  const open = opened.find((one) => one.id === args.id)
  if (!open) throw new Error(`${String(args.id)} is not open`)
  if (command === 'ai_cli_close') {
    open.closed = true
    open.channel.onmessage({ kind: 'end', code: null, timedOut: false, stopped: true, err: '' })
    return null
  }
  if (command === 'ai_cli_say') {
    const said = args.say as Record<string, unknown>
    open.said.push(said)
    setTimeout(() => {
      for (const one of answer(open, said)) line(open.channel, one)
    }, 0)
  }
  return null
}
vi.mock('../../../crate/src/native', () => ({ Channel: FakeChannel }))
vi.mock('../../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../../platform/src/tauri')>()),
  invoke: fakeInvoke,
  isDesktop: true,
}))
const { createLocalEngine } = await import('./engine')
const { ai } = await import('../../../ai-providers/src/api')
const { instructionsKept, standingInstructions } = await import('../store/standing.svelte')
const { DEFAULT_WINDOW: SEED_WINDOW } = await import('../chat/window')
const { estimateText } = await import('../chat/usage')
const CLAUDE: Provider & { kind: 'claude-code' } = {
  id: 'cc',
  kind: 'claude-code',
  name: 'Claude Code',
  model: '',
}
const CODEX: Provider & { kind: 'codex' } = { id: 'cx', kind: 'codex', name: 'Codex', model: '' }
const GEMINI: Provider & { kind: 'gemini-cli' } = {
  id: 'gm',
  kind: 'gemini-cli',
  name: 'Gemini CLI',
  model: '',
}
const WORK = { ...CLAUDE, id: 'cc-2', name: 'Work', own: true as const }
const accounts = { accounts: [CLAUDE, WORK, CODEX, GEMINI], active: {}, defaultVendor: '' as const, uses: {} }
await ai.change(({ tables, ...shelf }) => ({
  ...shelf,
  tables: Object.fromEntries(Object.entries(tables).map(([owner, table]) => [owner, { ...table, accounts }])),
}))
function thread(provider: Provider, extra: Partial<Thread> = {}): Thread {
  return {
    id: 'thread-1',
    space: 'Notes',
    title: '',
    provider: provider.id,
    model: '',
    effort: 'auto',
    mode: 'approve',
    turns: [],
    usage: { input: 0, cached: 0, output: 0, reasoning: 0, window: null },
    created: 0,
    updated: 0,
    ...extra,
  }
}
const draft = (text: string): Draft => ({ text, attachments: [] })
const QUIET = {
  answer: () => Promise.resolve(true),
  answered: () => new Promise<boolean>(() => undefined),
  asked: () => Promise.resolve(() => undefined),
}
function engine(provider: Provider, instructions = '') {
  const kind = provider.kind === 'codex' || provider.kind === 'gemini-cli' ? provider.kind : 'claude-code'
  return createLocalEngine(kind, {
    provider: (id) => (id === provider.id ? provider : null),
    answers: QUIET,
    instructions: () => Promise.resolve(instructions),
  })
}
async function send(
  provider: Provider,
  on: Thread,
  text: string,
  built = engine(provider),
  signal = new AbortController().signal,
) {
  const events: EngineEvent[] = []
  await built.send(on, draft(text), (event) => events.push(event), signal)
  return events
}
const claudeTurn = (text: string, window = 200000) => [
  JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-opus-5-5[1m]' }),
  JSON.stringify({
    type: 'stream_event',
    event: {
      type: 'message_start',
      message: {
        model: 'claude-opus-5-5',
        usage: { input_tokens: 100, cache_read_input_tokens: 20 },
      },
    },
  }),
  JSON.stringify({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Hmm.' } },
  }),
  JSON.stringify({
    type: 'assistant',
    message: {
      content: [{ type: 'tool_use', id: 'u1', name: 'mcp__orden__read_note', input: { path: 'Herons.md' } }],
    },
  }),
  JSON.stringify({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'Herons wade.' }] },
  }),
  JSON.stringify({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text } },
  }),
  JSON.stringify({
    type: 'stream_event',
    event: { type: 'message_delta', usage: { output_tokens: 9 } },
  }),
  JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    modelUsage: { 'claude-opus-5-5': { contextWindow: window } },
  }),
]
beforeEach(() => {
  opened = []
  listed = null
  answer = (_, said) => (said.kind === 'turn' ? claudeTurn('Herons wait.') : [])
})
describe('a call that asks the reader, in a program’s session', () => {
  function questions() {
    let hear: ((asked: { id: string; agent: string; verb: string; category: string }) => void) | null = null
    let reply: (allow: boolean) => void = () => undefined
    const given: { id: string; allow: boolean }[] = []
    const answers = {
      answer: (id: string, allow: boolean) => {
        given.push({ id, allow })
        return Promise.resolve(true)
      },
      answered: () => new Promise<boolean>((resolve) => (reply = resolve)),
      asked: (on: NonNullable<typeof hear>) => {
        hear = on
        return Promise.resolve(() => (hear = null))
      },
    }
    const built = createLocalEngine('claude-code', {
      provider: (id) => (id === CLAUDE.id ? CLAUDE : null),
      answers,
    })
    return {
      built,
      given,
      reply: (allow: boolean) => reply(allow),
      raise: (verb: string, agent = 'orden-cc', category = 'writing') => hear?.({ id: 'q1', agent, verb, category }),
    }
  }
  function held(stopped = false) {
    const lines = claudeTurn('Herons wait.')
    let rest: () => void = () => undefined
    answer = (open, said) => {
      if (said.kind !== 'turn') return []
      rest = () => {
        for (const one of stopped ? lines.slice(-1) : lines.slice(4)) line(open.channel, one)
      }
      return lines.slice(0, 4)
    }
    return () => rest()
  }
  test('its running row becomes the question, and the answer the program heard ends it', async () => {
    const go = held()
    const { built, raise } = questions()
    const on = thread(CLAUDE)
    const events: EngineEvent[] = []
    const sent = built.send(on, draft('what waits?'), (event) => events.push(event), new AbortController().signal)
    await vi.waitFor(() => expect(on.turns.at(-1)?.parts[1]).toMatchObject({ state: 'running' }))
    raise('edit_note')
    raise('read_note', 'orden-somebody-else')
    expect(on.turns.at(-1)?.parts[1]).toMatchObject({ state: 'running' })
    raise('read_note')
    expect(on.turns.at(-1)?.parts[1]).toMatchObject({
      state: 'asking',
      result: { approval: 'q1' },
    })
    go()
    await sent
    expect(on.turns.at(-1)?.parts[1]).toMatchObject({ state: 'ok' })
  })
  test('answered, its row runs again until the program is done with it (lxorb/orden-issues#1743)', async () => {
    const go = held()
    const { built, raise, reply } = questions()
    const on = thread(CLAUDE)
    const states: string[] = []
    const sent = built.send(
      on,
      draft('what waits?'),
      (event) => event.type === 'part' && event.part.kind === 'tool' && states.push(event.part.state),
      new AbortController().signal,
    )
    await vi.waitFor(() => expect(states).toEqual(['running']))
    raise('read_note')
    reply(true)
    await vi.waitFor(() => expect(states).toEqual(['running', 'asking', 'running']))
    go()
    await sent
    expect(states).toEqual(['running', 'asking', 'running', 'ok'])
  })
  const asks = (id: string, input: object) =>
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id, name: 'mcp__orden__ask_reader', input }] },
    })
  const told = (id: string, content: string) =>
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } })
  test('a question of the program is its call’s card, also told early, asked for again, or while steered (lxorb/orden-issues#2026)', async () => {
    let hear: (asked: Asked) => void = () => undefined
    const given: unknown[][] = []
    const built = createLocalEngine('claude-code', {
      provider: () => CLAUDE,
      answers: {
        answer: (...args) => (given.push(args), Promise.resolve(true)),
        answered: () => new Promise<boolean>(() => undefined),
        asked: (on) => ((hear = on), Promise.resolve(() => undefined)),
      },
    })
    answer = () => []
    const on = thread(CLAUDE)
    const sent = built.send(on, draft('go'), () => undefined, new AbortController().signal)
    await vi.waitFor(() => expect(opened[0]?.said).toHaveLength(1))
    const say = (text: string) => opened[0] && line(opened[0].channel, text)
    const rows = () => on.turns.flatMap((turn) => turn.parts.flatMap((part) => (part.kind === 'tool' ? [part] : [])))
    const questions = [{ question: 'Which?', header: '', options: [] }]
    const asked = { id: 'ask_1', agent: 'orden-cc', verb: 'ask_reader', category: '', questions }
    hear({ ...asked, id: 'ask_0', thread: 'another' })
    hear({ ...asked, thread: 'thread-1' })
    expect(rows()).toEqual([])
    say(asks('u1', { message: 'Which?' }))
    expect(rows()).toMatchObject([{ state: 'asking', result: { approval: 'ask_1', questions } }])
    await built.steer(on, 'hurry')
    say(told('u1', '{"id":"ask_1","waiting":true}'))
    expect(rows()).toMatchObject([{ id: 'u1', state: 'ok' }])
    say(asks('u3', { message: 'Another?' }))
    expect(rows()[1]).toMatchObject({ id: 'u3', state: 'running' })
    say(told('u3', '{}'))
    say(asks('u2', { id: 'ask_1' }))
    expect(rows()[2]).toMatchObject({ id: 'u2', state: 'asking', result: { approval: 'ask_1' } })
    expect(given).toEqual([])
    say(claudeTurn('').at(-1) ?? '')
    await sent
    expect(given).toEqual([['ask_1', false]])
    expect(rows().map((one) => one.state)).toEqual(['ok', 'ok', 'error'])
  })
  test('a question left open when the turn stops is answered no', async () => {
    const asked = held(true)
    const second = questions()
    const other = thread(CLAUDE)
    const stopping = new AbortController()
    const again = second.built.send(other, draft('again'), () => undefined, stopping.signal)
    await vi.waitFor(() => expect(other.turns.at(-1)?.parts[1]).toMatchObject({ state: 'running' }))
    second.raise('read_note')
    stopping.abort()
    asked()
    await again
    expect(second.given).toEqual([{ id: 'q1', allow: false }])
    expect(other.turns.at(-1)?.parts[1]).toMatchObject({ state: 'error' })
  })
})
describe('Stop in a program’s session (lxorb/orden-issues#1743)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  test('ends an answer the program will not stop, and leaves the one asked after it alone', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    const ended: string[] = []
    const ask = (signal: AbortSignal) =>
      void built.send(on, draft('go'), (event) => event.type === 'done' && ended.push(event.stop), signal)
    const first = new AbortController()
    answer = (_, said) =>
      said.kind === 'interrupt' ? [JSON.stringify({ type: 'result', subtype: 'error_during_execution' })] : []
    ask(first.signal)
    await vi.advanceTimersByTimeAsync(100)
    first.abort()
    await vi.advanceTimersByTimeAsync(100)
    expect(ended).toEqual(['stopped'])
    answer = () => []
    const second = new AbortController()
    ask(second.signal)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ended).toEqual(['stopped'])
    second.abort()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(ended).toEqual(['stopped', 'stopped'])
  })
})
describe('a switch of account', () => {
  test('the next send opens a session in the account now in use, the turns carried', async () => {
    let answering: Provider = CLAUDE
    const built = createLocalEngine('claude-code', {
      provider: () => answering,
      answers: QUIET,
      instructions: () => Promise.resolve(''),
    })
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    answering = WORK
    await send(WORK, on, 'two', built)
    expect(opened.map((one) => one.opening.home)).toEqual([null, ai.logins['cc-2']?.split('/')[1]])
    expect(opened.map((one) => (one.opening.agent as { id: string }).id)).toEqual(['cc', 'cc-2'])
    const seed = opened[1]?.said[0] as { text?: string } | undefined
    expect(seed?.text).toContain('one')
  })
  test('a session is of the sign-in it was opened with, also when the next account has the same id', async () => {
    const built = engine(WORK)
    const on = thread(WORK)
    await send(WORK, on, 'one', built)
    await send(WORK, on, 'two', built)
    expect(opened).toHaveLength(1)
    const before = ai.logins['cc-2']
    await ai.change(({ tables, ...shelf }) => ({
      ...shelf,
      tables: Object.fromEntries(Object.entries(tables).map(([owner, table]) => [owner, { ...table, logins: {} }])),
    }))
    await send(WORK, on, 'three', built)
    expect(ai.logins['cc-2']).not.toBe(before)
    expect(opened.map((one) => one.opening.home)).toEqual([before, ai.logins['cc-2']].map((one) => one?.split('/')[1]))
  })
})
describe('a Claude Code thread', () => {
  test('streams thinking, a row per tool call and the words, with the program’s counts', async () => {
    const on = thread(CLAUDE)
    const events = await send(CLAUDE, on, 'what waits?')
    const answer = on.turns.at(-1)
    expect(answer?.parts.map((part) => part.kind)).toEqual(['thinking', 'tool', 'text'])
    expect(answer?.parts[1]).toMatchObject({ verb: 'read_note', state: 'ok' })
    expect(answer?.parts[2]).toEqual({ kind: 'text', text: 'Herons wait.' })
    expect(on.usage).toEqual({ input: 120, cached: 20, output: 9, reasoning: 0, window: 200000 })
    expect(events.find((one) => one.type === 'model')).toEqual({
      type: 'model',
      model: 'claude-opus-5-5',
    })
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'end' })
    expect(on.title).toBe('what waits?')
  })
  test('opens one session with Orden’s tools in the thread’s mode, and keeps it', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE, { model: 'opus', effort: 'high' })
    await send(CLAUDE, on, 'one', built)
    on.model = 'sonnet'
    on.effort = 'max'
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(1)
    expect(opened[0]?.opening).toEqual({
      tool: 'claude-code',
      agent: { id: 'cc', name: 'Claude Code', readerTabs: true },
      mode: 'approve',
      model: 'opus',
      effort: 'high',
      home: null,
      thread: 'thread-1',
      space: 'Notes',
    })
    expect(opened[0]?.said.map((one) => one.kind)).toEqual(['turn', 'model', 'effort', 'turn'])
    expect(opened[0]?.said[1]).toEqual({ kind: 'model', model: 'sonnet' })
    expect(opened[0]?.said[2]).toEqual({ kind: 'effort', effort: 'max' })
    expect(opened[0]?.said[3]).toEqual({ kind: 'turn', text: 'two', images: [] })
  })
  test('hands the session only the tools the thread may use, and none it keeps out', async () => {
    const on = thread(CLAUDE, { only: ['update_task', 'list_tasks'], without: ['list_tasks'] })
    await send(CLAUDE, on, 'one')
    expect(opened[0]?.opening).toMatchObject({ only: ['update_task', 'list_tasks'], without: ['list_tasks'] })
  })
  test('tells the session the space its thread works in', async () => {
    await send(CLAUDE, thread(CLAUDE, { space: 'Garden' }), 'one')
    expect(opened[0]?.opening).toMatchObject({ space: 'Garden' })
  })
  test('a new mode is a new session, seeded with the instructions and the transcript', async () => {
    const built = engine(CLAUDE, 'File papers under Reading.')
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    on.mode = 'full'
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
    expect(opened[0]?.closed).toBe(true)
    expect(opened[1]?.opening.mode).toBe('full')
    expect(opened[1]?.said[0]?.text).toBe(
      [
        '<instructions>\nFile papers under Reading.\n</instructions>',
        '<conversation>\n<user>\none\n</user>\n<assistant>\nHerons wait.\n</assistant>\n</conversation>',
        '<user>\ntwo\n</user>',
      ].join('\n\n'),
    )
  })
  test.each([
    ['space', (on: Thread) => (on.space = 'Garden')],
    ['set of tools kept out', (on: Thread) => (on.without = ['edit_note'])],
    ['set of tools let in', (on: Thread) => (on.only = ['read_note'])],
  ])('a new %s is a new session, the old one closed with its token', async (_, change) => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    change(on)
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
    expect(opened[0]?.closed).toBe(true)
    expect(opened[1]?.opening).toMatchObject({
      ...(on.space ? { space: on.space } : {}),
      ...(on.without ? { without: on.without } : {}),
      ...(on.only ? { only: on.only } : {}),
    })
  })
  test('a chat cut back for Ask again opens a new session seeded with only what is left', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    await send(CLAUDE, on, 'two', built)
    on.turns.splice(2)
    built.rewound?.(on)
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
    expect(opened[0]?.closed).toBe(true)
    expect(opened[1]?.said[0]?.text).toBe(
      [
        '<conversation>\n<user>\none\n</user>\n<assistant>\nHerons wait.\n</assistant>\n</conversation>',
        '<user>\ntwo\n</user>',
      ].join('\n\n'),
    )
  })
  test('a session that ended is opened again and seeded', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    opened[0]?.channel.onmessage({
      kind: 'end',
      code: null,
      timedOut: true,
      stopped: false,
      err: '',
    })
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
    expect(String(opened[1]?.said[0]?.text)).toContain('<conversation>')
  })
  test('a stop interrupts the turn and keeps what arrived', async () => {
    answer = (_, said) =>
      said.kind === 'interrupt'
        ? ['{"type":"result","subtype":"error_during_execution","is_error":true}']
        : said.kind === 'turn'
          ? [
              '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Her"}}}',
            ]
          : []
    const stopper = new AbortController()
    const on = thread(CLAUDE)
    const sending = send(CLAUDE, on, 'long', engine(CLAUDE), stopper.signal)
    await vi.waitFor(() => expect(on.turns.at(-1)?.parts).toHaveLength(1))
    stopper.abort()
    const events = await sending
    expect(opened[0]?.said.at(-1)).toEqual({ kind: 'interrupt' })
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    expect(on.turns.at(-1)?.parts).toEqual([
      { kind: 'text', text: 'Her' },
      { kind: 'notice', code: 'stopped', text: '' },
    ])
  })
  test('a plan at its limit is the reader’s plan, and said as the limit', async () => {
    answer = () => [
      '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","resetsAt":1790819400}}',
      '{"type":"result","is_error":true,"result":"You\'ve hit your limit"}',
    ]
    const on = thread(CLAUDE)
    const events = await send(CLAUDE, on, 'hi')
    expect(events.filter((one) => one.type === 'limit').at(-1)).toEqual({
      type: 'limit',
      limit: { state: 'reached', until: 1790819400_000, untilWords: null },
    })
    const done = events.at(-1)
    expect(done).toMatchObject({ type: 'done', stop: 'error' })
    expect(done?.type === 'done' && done.error).toMatch(/Claude plan is at its limit until /)
  })
  test('takes no words into a running Claude turn, which would answer them only after it, so they wait in the queue (#2046)', async () => {
    let holding: Open | undefined
    answer = (open, said) => {
      if (said.kind === 'turn') holding ??= open
      return said.kind === 'interrupt' ? ['{"type":"result","subtype":"error_during_execution","is_error":true}'] : []
    }
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    const stopper = new AbortController()
    const sending = send(CLAUDE, on, 'one', built, stopper.signal)
    await vi.waitFor(() => expect(holding).toBeDefined())
    expect(await built.steer(on, 'and shorter')).toBe(false)
    expect(opened[0]?.said.map((one) => one.kind)).toEqual(['turn'])
    expect(on.turns.map((turn) => turn.role)).toEqual(['you', 'model'])
    stopper.abort()
    await sending
  })
  test('lists the models Claude Code lists', async () => {
    listed = {
      models: [{ value: 'opus[1m]', displayName: 'Opus', supportedEffortLevels: ['low', 'max'] }],
    }
    const models = await engine(CLAUDE).models(CLAUDE)
    expect(models).toEqual([
      {
        id: 'opus[1m]',
        name: 'Opus',
        window: 1_000_000,
        efforts: ['auto', 'low', 'max'],
        images: true,
        fast: false,
      },
    ])
  })
})
const codexTurn = (text: string) => [
  JSON.stringify({ method: 'turn/started', params: { threadId: 'x', turn: { id: 'u' } } }),
  JSON.stringify({
    method: 'item/agentMessage/delta',
    params: { threadId: 'x', turnId: 'u', itemId: 'a', delta: text },
  }),
  JSON.stringify({
    method: 'thread/tokenUsage/updated',
    params: {
      threadId: 'x',
      turnId: 'u',
      tokenUsage: {
        last: {
          inputTokens: 300,
          cachedInputTokens: 100,
          outputTokens: 20,
          reasoningOutputTokens: 5,
        },
        modelContextWindow: 272000,
      },
    },
  }),
  JSON.stringify({
    method: 'turn/completed',
    params: { threadId: 'x', turn: { id: 'u', status: 'completed' } },
  }),
]
describe('a Codex thread', () => {
  test('answers a turn with the window Codex counts', async () => {
    answer = (_, said) => (said.kind === 'turn' ? codexTurn('Herons wait.') : [])
    const on = thread(CODEX, { model: 'gpt-fake', effort: 'off', fast: true })
    const events = await send(CODEX, on, 'what waits?')
    expect(opened[0]?.opening).toMatchObject({
      tool: 'codex',
      mode: 'approve',
      model: 'gpt-fake',
      effort: 'off',
    })
    expect(on.turns.at(-1)?.parts).toEqual([{ kind: 'text', text: 'Herons wait.' }])
    expect(on.usage).toEqual({ input: 300, cached: 100, output: 20, reasoning: 5, window: 272000 })
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'end' })
  })
  test('steers the running turn and says Fast when it changes', async () => {
    let held = false
    answer = (_, said) => {
      if (said.kind === 'turn' && !held) {
        held = true
        return []
      }
      return said.kind === 'steer' ? codexTurn('Shorter.') : []
    }
    const built = engine(CODEX)
    const on = thread(CODEX)
    const sending = send(CODEX, on, 'long', built)
    await vi.waitFor(() => expect(held).toBe(true))
    await built.steer(on, 'shorter')
    await sending
    expect(opened[0]?.said.map((one) => one.kind)).toEqual(['turn', 'steer'])
    answer = (_, said) => (said.kind === 'turn' ? codexTurn('ok') : [])
    on.fast = true
    await send(CODEX, on, 'again', built)
    expect(opened[0]?.said.slice(2)).toEqual([
      { kind: 'fast', on: true },
      { kind: 'turn', text: 'again', images: [] },
    ])
  })
  test('a thread Codex would not start ends in its words', async () => {
    answer = () => []
    const on = thread(CODEX)
    const built = engine(CODEX)
    const sending = send(CODEX, on, 'hi', built)
    await vi.waitFor(() => expect(opened).toHaveLength(1))
    opened[0]?.channel.onmessage({
      kind: 'end',
      code: null,
      timedOut: false,
      stopped: false,
      err: 'orden mcp has no token',
    })
    const events = await sending
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'error', error: 'orden mcp has no token' })
  })
})
describe('a question put to Codex', () => {
  test('is a thread with no tool, answered and closed', async () => {
    const { askLocal } = await import('../../../ai-providers/src/local/ask')
    answer = (_, said) => (said.kind === 'turn' ? codexTurn('Herons wait.') : [])
    const pieces: string[] = []
    const answered = await askLocal({
      provider: CODEX,
      model: '',
      messages: [{ role: 'user', content: 'What waits?' }],
      stream: (piece) => pieces.push(piece),
    })
    expect(answered).toBe('Herons wait.')
    expect(pieces).toEqual(['Herons wait.'])
    expect(opened[0]?.opening).toMatchObject({ tool: 'codex', mode: null, model: null })
    expect(opened[0]?.said[0]).toEqual({
      kind: 'turn',
      text: '<user>\nWhat waits?\n</user>',
      images: [],
    })
    await vi.waitFor(() => expect(opened[0]?.closed).toBe(true))
  })
  test('at the plan’s limit says so in Orden’s words', async () => {
    const { askLocal } = await import('../../../ai-providers/src/local/ask')
    answer = () => [
      JSON.stringify({
        method: 'turn/completed',
        params: {
          threadId: 'x',
          turn: {
            id: 'u',
            status: 'failed',
            error: {
              message: 'You hit your usage limit. Try again at 3:05 PM.',
              codexErrorInfo: 'usageLimitExceeded',
            },
          },
        },
      }),
    ]
    const asking = askLocal({
      provider: CODEX,
      model: '',
      messages: [{ role: 'user', content: 'hi' }],
    })
    await expect(asking).rejects.toThrow(/ChatGPT plan is at its limit until 3:05 PM/)
  })
})
const codexGoal = (status: string) =>
  JSON.stringify({
    method: 'thread/goal/updated',
    params: {
      threadId: 'x',
      turnId: null,
      goal: { threadId: 'x', objective: 'o', status, tokensUsed: 0, timeUsedSeconds: 0 },
    },
  })
async function pursue(built: Engine, on: Thread, to: GoalTo, signal = new AbortController().signal) {
  const events: EngineEvent[] = []
  if (!built.goal) throw new Error('this engine runs no goal of its own')
  const state = await built.goal(on, to, (event) => events.push(event), signal)
  return { state, events }
}
const words = (on: Thread) =>
  on.turns.map((one) =>
    one.role === 'you'
      ? `you: ${one.draft?.text ?? ''}`
      : one.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join(' '),
  )
describe('a program’s own goal', () => {
  test('Codex sets it, starts the work, and goes on turn after turn until it says it is met', async () => {
    answer = (_, said) => {
      if (said.kind === 'goal') return [codexGoal('active')]
      if (said.kind !== 'turn') return []
      const last = codexTurn(' Done.')
      return [...codexTurn('Filed.'), ...last.slice(0, -1), codexGoal('complete'), ...last.slice(-1)]
    }
    const on = thread(CODEX)
    const { state, events } = await pursue(engine(CODEX), on, {
      do: 'set',
      condition: 'the inbox is filed',
      tokens: 50_000,
    })
    expect(state).toBe('met')
    expect(opened[0]?.said).toEqual([
      { kind: 'goal', goal: { do: 'set', objective: 'the inbox is filed', budget: 50_000 } },
      { kind: 'turn', text: 'the inbox is filed', images: [] },
    ])
    expect(words(on)).toEqual(['you: the inbox is filed', 'Filed.', ' Done.'])
    expect(events.filter((one) => one.type === 'done')).toEqual([{ type: 'done', stop: 'end' }])
  })
  test('Codex resumes it with its own pause undone and the next turn’s words', async () => {
    answer = (_, said) =>
      said.kind === 'turn'
        ? [...codexTurn('More.').slice(0, -1), codexGoal('budgetLimited'), ...codexTurn('').slice(-1)]
        : []
    const on = thread(CODEX)
    const { state } = await pursue(engine(CODEX), on, {
      do: 'resume',
      condition: 'the inbox is filed',
      text: 'Keep working toward the goal: the inbox is filed',
    })
    expect(state).toBe('budget_limited')
    expect(opened[0]?.said).toEqual([
      { kind: 'goal', goal: { do: 'resume' } },
      { kind: 'turn', text: 'Keep working toward the goal: the inbox is filed', images: [] },
    ])
  })
  test('a stop holds it, so the program does not start its next turn', async () => {
    answer = (_, said) =>
      said.kind === 'turn'
        ? [codexTurn('Fil')[0] ?? '', codexTurn('Fil')[1] ?? '']
        : said.kind === 'interrupt'
          ? [
              JSON.stringify({
                method: 'turn/completed',
                params: { threadId: 'x', turn: { id: 'u', status: 'interrupted' } },
              }),
            ]
          : []
    const stopper = new AbortController()
    const on = thread(CODEX)
    const going = pursue(engine(CODEX), on, { do: 'set', condition: 'c' }, stopper.signal)
    await vi.waitFor(() => expect(on.turns.at(-1)?.parts).toHaveLength(1))
    stopper.abort()
    const { state } = await going
    expect(state).toBe('paused')
    expect(opened[0]?.said.slice(-2)).toEqual([{ kind: 'goal', goal: { do: 'pause' } }, { kind: 'interrupt' }])
  })
  test('a stop between two of its turns holds it at once, and keeps the session', async () => {
    answer = (_, said) => (said.kind === 'turn' ? codexTurn('Filed.') : [])
    const stopper = new AbortController()
    const on = thread(CODEX)
    const going = pursue(engine(CODEX), on, { do: 'set', condition: 'c' }, stopper.signal)
    await vi.waitFor(() => expect(on.turns.at(-1)?.parts).toEqual([{ kind: 'text', text: 'Filed.' }]))
    stopper.abort()
    const { state, events } = await going
    expect(state).toBe('paused')
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    await vi.waitFor(() => expect(opened[0]?.said.at(-1)).toEqual({ kind: 'goal', goal: { do: 'pause' } }))
    await settle()
    expect(opened[0]?.closed).toBe(false)
  })
  test('Codex pauses and clears it in the session, at once', async () => {
    answer = (_, said) => (said.kind === 'turn' ? codexTurn('ok') : [])
    const built = engine(CODEX)
    const on = thread(CODEX)
    await send(CODEX, on, 'hi', built)
    expect((await pursue(built, on, { do: 'pause' })).state).toBe('paused')
    expect((await pursue(built, on, { do: 'clear' })).state).toBe('cleared')
    expect(opened[0]?.said.slice(1)).toEqual([
      { kind: 'goal', goal: { do: 'pause' } },
      { kind: 'goal', goal: { do: 'clear' } },
    ])
  })
  test('Claude Code’s is its own message, answered as one, and says nothing of where it stands', async () => {
    answer = (_, said) => (said.kind === 'turn' || said.kind === 'goal' ? claudeTurn('Herons wait.') : [])
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'hi', built)
    const { state, events } = await pursue(built, on, {
      do: 'set',
      condition: 'tests pass',
      tokens: 9,
    })
    expect(state).toBeNull()
    expect(opened[0]?.said.at(-1)).toEqual({
      kind: 'goal',
      goal: { do: 'set', objective: 'tests pass' },
    })
    expect(words(on).slice(2)).toEqual(['you: tests pass', 'thinking tool Herons wait.'])
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'end' })
  })
  test('a Claude Code session that has to be seeded hears the transcript first, then the goal', async () => {
    answer = (_, said) => (said.kind === 'turn' || said.kind === 'goal' ? claudeTurn('Herons wait.') : [])
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', engine(CLAUDE))
    const { state } = await pursue(engine(CLAUDE), on, { do: 'set', condition: 'tests pass' })
    expect(state).toBeNull()
    expect(opened[1]?.said.map((one) => one.kind)).toEqual(['turn', 'goal'])
    expect(String(opened[1]?.said[0]?.text)).toContain('<conversation>')
    expect(words(on).slice(2)).toEqual(['you: tests pass', 'thinking tool Herons wait.', 'thinking tool Herons wait.'])
  })
  test('Claude Code has no paused goal: a pause clears it there, and Orden keeps the condition', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'hi', built)
    expect((await pursue(built, on, { do: 'pause' })).state).toBe('paused')
    expect(opened[0]?.said.at(-1)).toEqual({ kind: 'goal', goal: { do: 'clear' } })
  })
})
describe('the Gemini CLI', () => {
  beforeEach(() => {
    opened = []
    listed = null
  })
  test('opens with no effort, hears its stream-json, and offers its aliases', async () => {
    answer = (_open, said) =>
      said.kind === 'turn'
        ? [
            '{"type":"init","session_id":"s-1","model":"gemini-3.8-flash"}',
            '{"type":"tool_use","tool_name":"mcp_orden_read_note","tool_id":"r1","parameters":{"path":"a.md"}}',
            '{"type":"tool_result","tool_id":"r1","status":"success","output":"Herons."}',
            '{"type":"message","role":"assistant","content":"Herons.","delta":true}',
            '{"type":"result","status":"success","stats":{"input_tokens":9,"output_tokens":2,"cached":0}}',
          ]
        : []
    const on = thread(GEMINI, { effort: 'high' })
    const built = engine(GEMINI)
    const events = await send(GEMINI, on, 'What is in a.md?', built)
    expect(opened[0]?.opening).toMatchObject({ tool: 'gemini-cli', effort: null, mode: 'approve' })
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'end' })
    expect(events).toContainEqual({ type: 'model', model: 'gemini-3.8-flash' })
    const model = on.turns[1]
    expect(model?.parts.map((one) => one.kind)).toEqual(['tool', 'text'])
    expect(model?.parts[0]).toMatchObject({ verb: 'read_note', state: 'ok' })
    expect(on.usage).toMatchObject({ input: 9, output: 2 })
    expect((await built.models(GEMINI)).map((one) => one.id)).toEqual(['auto', 'pro', 'flash', 'flash-lite'])
    expect(await built.steer(on, 'and a stork')).toBe(false)
  })
  test('a session that ends unanswered says the program’s last words', async () => {
    answer = (open, said) => {
      if (said.kind === 'turn') {
        setTimeout(() => {
          open.channel.onmessage({
            kind: 'end',
            code: 1,
            timedOut: false,
            stopped: false,
            err: 'Error: boom\n',
          })
        }, 0)
      }
      return []
    }
    const on = thread(GEMINI)
    const events = await send(GEMINI, on, 'Hello')
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'error', error: 'Error: boom' })
  })
})
describe('a question raised in one of two threads on one program', () => {
  interface Asked {
    id: string
    agent: string
    verb: string
    category: string
    thread?: string
    summary?: string
  }
  async function twoAsked(asked: Omit<Asked, 'id' | 'agent' | 'verb' | 'category'>) {
    const rests: (() => void)[] = []
    const lines = claudeTurn('Herons wait.')
    answer = (open, said) => {
      if (said.kind !== 'turn') return []
      rests.push(() => {
        for (const one of lines.slice(4)) line(open.channel, one)
      })
      return lines.slice(0, 4)
    }
    const hearers: ((asked: Asked) => void)[] = []
    const given: { id: string; allow: boolean }[] = []
    const built = createLocalEngine('claude-code', {
      provider: (id) => (id === CLAUDE.id ? CLAUDE : null),
      answers: {
        answer: (id: string, allow: boolean) => {
          given.push({ id, allow })
          return Promise.resolve(true)
        },
        answered: () => new Promise<boolean>(() => undefined),
        asked: (on: (asked: Asked) => void) => {
          hearers.push(on)
          return Promise.resolve(() => hearers.splice(hearers.indexOf(on), 1))
        },
      },
    })
    const a = thread(CLAUDE, { id: 'thread-a' })
    const b = thread(CLAUDE, { id: 'thread-b' })
    const sentA = built.send(a, draft('what waits?'), () => undefined, new AbortController().signal)
    const sentB = built.send(b, draft('what waits?'), () => undefined, new AbortController().signal)
    await vi.waitFor(() => {
      expect(a.turns.at(-1)?.parts[1]).toMatchObject({ state: 'running' })
      expect(b.turns.at(-1)?.parts[1]).toMatchObject({ state: 'running' })
    })
    for (const hear of [...hearers]) {
      hear({ id: 'q1', agent: 'orden-cc', verb: 'read_note', category: 'writing', ...asked })
    }
    const states = [a, b].map((one) => (one.turns.at(-1)?.parts[1] as { state: string }).state)
    const resultOf = () => (b.turns.at(-1)?.parts[1] as { result?: { asks?: string; text: string } }).result
    const asking = resultOf()
    for (const rest of rests) rest()
    await Promise.all([sentA, sentB])
    return { given, states, asking, after: resultOf() }
  }
  test('says what it asks in the reader’s words, and keeps them once the program has its answer', async () => {
    const { asking, after } = await twoAsked({ thread: 'thread-b', summary: 'Copy Gym.md to Archive/' })
    expect(asking).toMatchObject({ asks: 'Copy Gym.md to Archive/', approval: 'q1' })
    expect(after).toMatchObject({ asks: 'Copy Gym.md to Archive/', text: 'Herons wade.' })
  })
  test('waits in the row of the thread that raised it, and the other thread is left alone', async () => {
    const { given, states } = await twoAsked({ thread: 'thread-b' })
    expect(given).toEqual([])
    expect(states).toEqual(['running', 'asking'])
  })
})
describe('a long chat whose program session ended, seeded again', () => {
  const geminiTurn = [
    '{"type":"message","role":"assistant","content":"Herons wait.","delta":true}',
    '{"type":"result","status":"success","stats":{"input_tokens":9,"output_tokens":2,"cached":0}}',
  ]
  const kinds = [
    { provider: CLAUDE, reply: () => claudeTurn('Herons wait.') },
    { provider: CODEX, reply: () => codexTurn('Herons wait.') },
    { provider: GEMINI, reply: () => geminiTurn },
  ]
  const words = 'Herons stand still in the shallows for a long time. '.repeat(80)
  function long(count: number): Thread['turns'] {
    const turns: Thread['turns'] = []
    for (let at = 0; at < count; at++) {
      turns.push({ id: `u${at}`, role: 'you', at, parts: [], draft: { text: `question ${at}`, attachments: [] } })
      turns.push({ id: `m${at}`, role: 'model', at, parts: [{ kind: 'text', text: `${words} answer ${at}` }] })
    }
    return turns
  }
  const usage = (window: number | null) => ({ input: 0, cached: 0, output: 0, reasoning: 0, window })
  async function seedOf(provider: Provider, more: Partial<Thread>, reply: () => string[]) {
    opened = []
    answer = (_, said) => (said.kind === 'turn' ? reply() : [])
    const on = thread(provider, more)
    await send(provider, on, 'and now?', engine(provider))
    const first = opened[0]?.said[0]?.text
    return { seed: typeof first === 'string' ? first : '', on }
  }
  test.each(kinds)(
    'keeps $provider.name’s seed inside half its window, newest first, and says what it left out',
    async ({ provider, reply }) => {
      const { seed, on } = await seedOf(provider, { turns: long(300), usage: usage(200_000) }, reply)
      expect(estimateText(seed)).toBeLessThan(100_000)
      expect(seed).toContain('answer 299')
      expect(seed).not.toContain('answer 0\n')
      expect(seed).toMatch(/\d+ earlier messages are left out to fit the model’s window/)
      expect(seed.trimEnd().endsWith('and now?\n</user>')).toBe(true)
      expect(on.turns.at(-1)?.parts[0]).toEqual({ kind: 'notice', code: 'compacted', text: '' })
    },
  )
  test.each(kinds)(
    'keeps $provider.name’s seed inside a careful window where none is known',
    async ({ provider, reply }) => {
      const { seed } = await seedOf(provider, { turns: long(300), usage: usage(null) }, reply)
      expect(estimateText(seed)).toBeLessThan(SEED_WINDOW / 2)
    },
  )
  test.each(kinds)(
    'seeds $provider.name with the summary for what was compacted, never the turns before it',
    async ({ provider, reply }) => {
      const turns = long(10)
      const compaction = {
        upTo: 'm4',
        kind: 'summary' as const,
        model: 'm',
        summary: 'They spoke of herons and egrets.',
      }
      const { seed, on } = await seedOf(provider, { turns, usage: usage(200_000), compaction }, reply)
      expect(seed).toContain('They spoke of herons and egrets.')
      expect(seed).not.toContain('question 4\n')
      expect(seed).toContain('question 5')
      expect(seed).not.toContain('left out')
      expect(on.turns.at(-1)?.parts.some((one) => one.kind === 'notice')).toBe(false)
    },
  )
  test('seeds a short chat whole, and says nothing was left out', async () => {
    const { seed } = await seedOf(CLAUDE, { turns: long(2), usage: usage(200_000) }, () => claudeTurn('ok'))
    expect(seed).toContain('question 0')
    expect(seed).not.toContain('left out')
  })
})
describe('a session let go', () => {
  test('a stopped /compact ends at once, and the next message goes on in a fresh session that knows the chat (lxorb/orden-issues#2031)', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    const halt = new AbortController()
    const compacting = built.compact(on, undefined, halt.signal)
    halt.abort()
    await compacting
    await vi.waitFor(() => expect(opened[0]?.closed).toBe(true))
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
    expect(JSON.stringify(opened[1]?.said)).toContain('one')
  })
  test('closes at once while nothing runs in it, and a later message opens a fresh one', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    expect(opened[0]?.closed).toBe(false)
    built.release?.(on)
    await vi.waitFor(() => expect(opened[0]?.closed).toBe(true))
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
  })
  test('closes once the answer it gives ends, never in the middle of it', async () => {
    const rest: (() => void)[] = []
    const lines = claudeTurn('Herons wait.')
    answer = (open, said) => {
      if (said.kind !== 'turn') return []
      rest.push(() => {
        for (const one of lines.slice(4)) line(open.channel, one)
      })
      return lines.slice(0, 4)
    }
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    const sending = send(CLAUDE, on, 'one', built)
    await vi.waitFor(() => expect(rest).toHaveLength(1))
    built.release?.(on)
    expect(opened[0]?.closed).toBe(false)
    rest[0]?.()
    await sending
    await vi.waitFor(() => expect(opened[0]?.closed).toBe(true))
  })
})
describe('a chat continued with a program after another provider', () => {
  test('is told it reads the whole chat again', async () => {
    const on = thread(CLAUDE, {
      turns: [
        { id: 'u0', role: 'you', at: 1, parts: [], draft: { text: 'one', attachments: [] } },
        {
          id: 'm0',
          role: 'model',
          at: 1,
          parts: [{ kind: 'text', text: 'Herons.' }],
          provider: 'anthropic',
          model: 'claude-opus-5-5',
        },
      ],
    })
    await send(CLAUDE, on, 'two')
    expect(on.turns[3]?.parts[0]).toEqual({
      kind: 'notice',
      code: 'model',
      text: 'Continued with Claude Code: it reads the whole chat again',
    })
  })
})
describe('the reader’s standing instructions in a program’s session', () => {
  test('seed the session, and a change opens a fresh one seeded with the new words', async () => {
    const built = createLocalEngine('claude-code', {
      provider: (id) => (id === CLAUDE.id ? CLAUDE : null),
      answers: QUIET,
      instructions: () => Promise.resolve(standingInstructions()),
    })
    const on = thread(CLAUDE)
    const seedOf = (at: number) => {
      const first = opened[at]?.said[0]?.text
      return typeof first === 'string' ? first : ''
    }
    instructionsKept.text = 'Keep explanations short and concise.'
    try {
      await send(CLAUDE, on, 'one', built)
      expect(seedOf(0)).toContain("The reader's standing instructions:\nKeep explanations short and concise.")
      await send(CLAUDE, on, 'two', built)
      expect(opened).toHaveLength(1)
      instructionsKept.text = 'Answer in German.'
      await send(CLAUDE, on, 'three', built)
      expect(opened).toHaveLength(2)
      expect(seedOf(1)).toContain('Answer in German.')
      instructionsKept.text = ''
      await send(CLAUDE, on, 'four', built)
      expect(seedOf(2)).not.toContain('standing instructions')
    } finally {
      instructionsKept.text = ''
    }
  })
})

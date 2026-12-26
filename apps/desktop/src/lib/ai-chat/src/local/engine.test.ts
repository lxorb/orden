import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Draft, EngineEvent, Thread } from '../../../ai-providers/src/chat/types'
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
  rests?: boolean
}
let opened: Open[] = []
let answer: (open: Open, said: Record<string, unknown>) => string[] = () => []
let listed: unknown = null
let steering = Promise.resolve()
let refused = ''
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
  if (command === 'ai_cli_ask') {
    await fakeInvoke('ai_cli_open', args)
    return await fakeInvoke('ai_cli_say', { id: args.id, say: { kind: 'turn', text: args.prompt } })
  }
  const open = opened.find((one) => one.id === args.id)
  if (!open) throw new Error(`${String(args.id)} is not open`)
  if (command === 'ai_cli_rest') {
    if (open.closed) throw new Error(`${open.id} is not open`)
    open.rests = args.on === true
  }
  if (command === 'ai_cli_stop') {
    open.closed = true
    open.channel.onmessage({ kind: 'end', code: null, timedOut: false, stopped: true, err: '' })
    return null
  }
  if (command === 'ai_cli_say') {
    const said = args.say as Record<string, unknown>
    open.said.push(said)
    if (said.kind === 'steer') await steering
    if (said.kind === refused) throw new Error('no such request')
    setTimeout(() => {
      for (const one of answer(open, said)) line(open.channel, one)
    }, 0)
  }
  return null
}
vi.mock('../../../crate/src/native', () => ({ Channel: FakeChannel }))
vi.mock('../../../platform/src/tauri', () => ({
  invoke: fakeInvoke,
  isDesktop: true,
}))
const { createLocalEngine } = await import('./engine')
const { ai } = await import('../../../ai-providers/src/api')
const { instructionsKept, standingInstructions } = await import('../store/standing.svelte')
const { COMPACTED, compactionIn, compactThread, toldTurn } = await import('../chat/transcript')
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
const READ =
  '<assistant>\n(called read_note {"path":"Herons.md"})\n</assistant>\n<assistant>\n(read_note answered) Herons wade.\n</assistant>'
beforeEach(() => {
  opened = []
  refused = ''
  listed = null
  answer = (_, said) => (said.kind === 'turn' ? claudeTurn('Herons wait.') : [])
})
describe('a call that asks the reader, in a program’s session', () => {
  function questions() {
    let hear: ((asked: Asked) => void) | null = null
    let reply: (allow: boolean) => void = () => undefined
    const given: { id: string; allow: boolean }[] = []
    const answers = {
      answer: (id: string, allow: boolean) => {
        given.push({ id, allow })
        return Promise.resolve(true)
      },
      answered: () => new Promise<boolean>((resolve) => (reply = resolve)),
      asked: (_: unknown, on: NonNullable<typeof hear>) => {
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
      raise: (verb: string) => hear?.({ id: 'q1', verb, category: 'writing' }),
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
        asked: (_, on) => ((hear = on), Promise.resolve(() => undefined)),
      },
    })
    answer = () => []
    const on = thread(CLAUDE)
    const sent = built.send(on, draft('go'), () => undefined, new AbortController().signal)
    await vi.waitFor(() => expect(opened[0]?.said).toHaveLength(1))
    const say = (text: string) => opened[0] && line(opened[0].channel, text)
    const rows = () => on.turns.flatMap((turn) => turn.parts.flatMap((part) => (part.kind === 'tool' ? [part] : [])))
    const questions = [{ question: 'Which?', header: '', options: [] }]
    const asked = { id: 'ask_1', verb: 'ask_reader', category: '', questions }
    hear(asked)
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
      agent: { id: 'cc', name: 'Claude Code' },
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
  test('an effort the program refuses is said, and the message waits for it (lxorb/orden-issues#3149)', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    on.effort = 'max'
    refused = 'effort'
    const events = await send(CLAUDE, on, 'two', built)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'error', error: 'no such request' })
    expect(opened[0]?.said.map((one) => one.kind)).toEqual(['turn', 'effort'])
    refused = ''
    await send(CLAUDE, on, 'three', built)
    expect(opened.at(-1)?.said.at(-1)?.text).toMatch(/one[^]*two[^]*three/)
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
        `<conversation>\n<user>\none\n</user>\n${READ}\n<assistant>\nHerons wait.\n</assistant>\n</conversation>`,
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
        `<conversation>\n<user>\none\n</user>\n${READ}\n<assistant>\nHerons wait.\n</assistant>\n</conversation>`,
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
  test('is counted by how far the total of its session moved, also when a turn hears the old one again', async () => {
    const count = (input: number, output: number) => {
      const tokenUsage = { total: { inputTokens: input, outputTokens: output }, last: { inputTokens: 1 } }
      return JSON.stringify({ method: 'thread/tokenUsage/updated', params: { tokenUsage } })
    }
    const turns = [
      [count(300, 20), count(700, 50), ...codexTurn('One.')],
      [count(700, 50), count(900, 60), ...codexTurn('Two.')],
      [count(0, 0), count(100, 5), ...codexTurn('Three.')],
    ]
    answer = (_, said) => (said.kind === 'turn' ? (turns.shift() ?? []) : [])
    const built = engine(CODEX)
    const on = thread(CODEX)
    await send(CODEX, on, 'one', built)
    expect(on.spent).toEqual({ input: 700, output: 50 })
    await send(CODEX, on, 'two', built)
    expect(on.spent).toEqual({ input: 900, output: 60 })
    await send(CODEX, on, 'three, after Codex set its total back', built)
    expect(on.spent).toEqual({ input: 1000, output: 65 })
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
  test('words steered as the answer ends are not taken, and leave the chat as it ended', async () => {
    answer = () => []
    const built = engine(CODEX)
    const on = thread(CODEX)
    const sending = send(CODEX, on, 'long', built)
    await vi.waitFor(() => expect(opened[0]?.said).toHaveLength(1))
    let taken: () => void = () => undefined
    steering = new Promise((resolve) => (taken = resolve))
    const took = built.steer(on, 'shorter')
    for (const one of codexTurn('Whole.')) if (opened[0]) line(opened[0].channel, one)
    expect((await sending).at(-1)).toEqual({ type: 'done', stop: 'end' })
    taken()
    expect(await took).toBe(false)
    expect(on.turns.map((one) => one.role)).toEqual(['you', 'model'])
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
  async function twoAsked(asked: Pick<Asked, 'summary'> = {}) {
    const rests: (() => void)[] = []
    const lines = claudeTurn('Herons wait.')
    answer = (open, said) => {
      if (said.kind !== 'turn') return []
      rests.push(() => {
        for (const one of lines.slice(4)) line(open.channel, one)
      })
      return lines.slice(0, 4)
    }
    const hearers = new Map<string, (asked: Asked) => void>()
    const given: { id: string; allow: boolean }[] = []
    const built = createLocalEngine('claude-code', {
      provider: (id) => (id === CLAUDE.id ? CLAUDE : null),
      answers: {
        answer: (id: string, allow: boolean) => {
          given.push({ id, allow })
          return Promise.resolve(true)
        },
        answered: () => new Promise<boolean>(() => undefined),
        asked: ({ thread }, on) => {
          hearers.set(thread, on)
          return Promise.resolve(() => undefined)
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
    hearers.get('thread-b')?.({ id: 'q1', verb: 'read_note', category: 'writing', ...asked })
    const states = [a, b].map((one) => (one.turns.at(-1)?.parts[1] as { state: string }).state)
    const resultOf = () => (b.turns.at(-1)?.parts[1] as { result?: { asks?: string; text: string } }).result
    const asking = resultOf()
    for (const rest of rests) rest()
    await Promise.all([sentA, sentB])
    return { given, states, asking, after: resultOf() }
  }
  test('says what it asks in the reader’s words, until the program has its answer', async () => {
    const { asking, after } = await twoAsked({ summary: 'Copy Gym.md to Archive/' })
    expect(asking).toMatchObject({ asks: 'Copy Gym.md to Archive/', approval: 'q1' })
    expect(after).toEqual({ text: 'Herons wade.', images: [], error: false })
  })
  test('waits in the row of the thread that raised it, and the other thread is left alone', async () => {
    const { given, states } = await twoAsked()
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
  let built: ReturnType<typeof engine>
  async function seedOf(provider: Provider, more: Partial<Thread>, reply: () => string[]) {
    opened = []
    answer = (_, said) => (said.kind === 'turn' ? reply() : [])
    const on = thread(provider, more)
    built = engine(provider)
    await send(provider, on, 'and now?', built)
    const first = opened.at(-1)?.said[0]?.text
    return { seed: typeof first === 'string' ? first : '', on }
  }
  test.each(kinds)(
    'gives $provider.name the whole chat again, with what its tools answered (lxorb/orden-issues#3153)',
    async ({ provider, reply }) => {
      const turns = long(100)
      const picture = { mime: 'image/png', data: 'aGk=' }
      turns[0]!.draft!.attachments = [{ label: 'heron.png', image: picture }]
      const result = { text: 'Egrets wade.', images: [], error: false }
      turns[1]!.parts.push({ kind: 'tool', id: 't', verb: 'read_note', args: { path: 'E.md' }, state: 'ok', result })
      const { seed, on } = await seedOf(provider, { turns, usage: usage(200_000) }, reply)
      expect(estimateText(seed)).toBeGreaterThan(100_000)
      for (let at = 0; at < 100; at++)
        for (const said of ['question', 'answer']) expect(seed).toContain(`${said} ${at}\n`)
      expect(seed).toMatch(/read_note[^]*E\.md[^]*Egrets wade\./)
      expect(seed.trimEnd().endsWith('and now?\n</user>')).toBe(true)
      expect(opened[0]?.said[0]).toMatchObject({ images: provider === GEMINI ? [] : [picture] })
      expect(on.turns.at(-1)?.parts.some((one) => one.kind === 'notice')).toBe(false)
    },
  )
  test.each(kinds)(
    'sums up for $provider.name a chat its window does not hold, and only then says so (lxorb/orden-issues#3153)',
    async ({ provider, reply }) => {
      const turns = long(110)
      const size = estimateText(JSON.stringify(turns.map((one) => one.draft?.text ?? one.parts)))
      expect(size).toBeGreaterThan(102_400)
      expect(size).toBeLessThan(128_000)
      const { seed, on } = await seedOf(provider, { turns, usage: usage(null) }, reply)
      expect(opened).toHaveLength(3)
      expect(seed).toContain('<summary of="the conversation so far">\nHerons wait.')
      expect(seed).not.toContain('question')
      expect(compactionIn(on.turns)).toMatchObject({ summary: 'Herons wait.', upTo: 'm109' })
      expect(on.turns.at(-1)?.parts.filter((one) => one.kind === 'notice')).toMatchObject([COMPACTED])
      await send(provider, on, 'and then?', built)
      expect(opened.at(-1)?.said.at(-1)).toMatchObject({ text: 'and then?' })
    },
  )
  test('counts the pictures of a chat too when it looks whether the window holds it (lxorb/orden-issues#3153)', async () => {
    const turns = long(2)
    const image = { mime: 'image/png', data: 'aGk=' }
    turns[0]!.draft!.attachments = Array.from({ length: 80 }, () => ({ label: 'heron.png', image }))
    const { on } = await seedOf(CLAUDE, { turns, usage: usage(null) }, () => claudeTurn('Herons wait.'))
    expect(opened.at(-1)?.said[0]).toMatchObject({ images: [] })
    expect(compactionIn(on.turns)?.summary).toBe('Herons wait.')
  })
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
      turns.splice(5, 0, toldTurn({ ...COMPACTED, compaction }))
      const { seed, on } = await seedOf(provider, { turns, usage: usage(200_000) }, reply)
      expect(seed).toContain('They spoke of herons and egrets.')
      expect(seed).not.toContain('question 4\n')
      expect(seed).toContain('question 5')
      expect(seed).not.toContain('left out')
      expect(on.turns.at(-1)?.parts.some((one) => one.kind === 'notice')).toBe(false)
    },
  )
  const noLines = {
    'claude-code': '{"type":"result","is_error":true,"result":"the model says no"}',
    codex: '{"method":"turn/completed","params":{"turn":{"status":"failed","error":{"message":"the model says no"}}}}',
    'gemini-cli': '{"type":"result","status":"error","error":{"message":"the model says no"}}',
  }
  const total = '"tokenUsage":{"total":{"inputTokens":300,"outputTokens":20},'
  const wordless = (line: string) => line.replace('Herons wait.', ' ').replace('"tokenUsage":{', total)
  test.each(kinds)(
    '/compact with $provider.name is its summary, a reason, or Stop, and the chat goes on from it (lxorb/orden-issues#3147)',
    async ({ provider, reply }) => {
      const quiet = () => new AbortController().signal
      const lastSaid = () => JSON.stringify(opened.at(-1)?.said)
      answer = (_, said) => (said.kind === 'turn' ? reply() : [])
      const on = thread(provider, { turns: long(2), usage: usage(200_000) })
      const result = { text: `${words}Egrets wade. ${words}`, images: [], error: false }
      on.turns[1]?.parts.push({
        kind: 'tool',
        id: 't',
        verb: 'read_note',
        args: { path: 'Egrets.md' },
        state: 'ok',
        result,
      })
      const before = structuredClone(on)
      const built = engine(provider)

      answer = (_, said) => (said.kind === 'turn' ? [noLines[provider.kind]] : [])
      await expect(built.compact(on, undefined, quiet())).rejects.toThrow('the model says no')
      answer = (_, said) => (said.kind === 'turn' ? reply().map(wordless) : [])
      await expect(built.compact(on, undefined, quiet())).rejects.toThrow('No answer')
      expect(on.spent?.input).toBeGreaterThan(0)
      delete on.spent
      answer = () => []
      const halt = new AbortController()
      const compacting = built.compact(on, undefined, halt.signal)
      halt.abort()
      await expect(compacting).rejects.toThrow()
      expect(on).toEqual(before)

      answer = (_, said) => (said.kind === 'turn' ? reply() : [])
      await send(provider, on, 'the last question', built)
      const program = opened.at(-1)
      compactThread(on, await built.compact(on, 'the shallows', quiet()))
      expect(lastSaid()).toContain('the last question')
      expect(lastSaid()).toMatch(/read_note[^]*Egrets\.md[^]*Egrets wade\./)
      expect(lastSaid()).toContain('Focus on: the shallows')
      expect(on.usage.input).toBe(estimateText('Herons wait.'))
      expect(on.turns.at(-1)?.parts).toMatchObject([{ kind: 'notice', code: 'compacted', text: '' }])
      await send(provider, on, 'and now?', built)
      expect(program?.closed).toBe(true)
      expect(lastSaid()).toContain('Herons wait.')
      expect(lastSaid()).toContain('and now?')
      expect(lastSaid()).not.toContain('question')
    },
  )
  test('a chat longer than the window is summed up in parts, none left out (lxorb/orden-issues#3147)', async () => {
    const on = thread(CLAUDE, { turns: long(100), usage: usage(40_000) })
    const made = await engine(CLAUDE).compact(on, undefined, new AbortController().signal)
    expect(made.summary).toBe('Herons wait.')
    const asks = opened.map((one) => String(one.said[0]?.text))
    expect(asks.length).toBeGreaterThan(2)
    for (const one of asks) expect(estimateText(one)).toBeLessThan(40_000)
    for (const one of asks.slice(1)) expect(one).toContain('<summary of="the conversation so far">\nHerons wait.')
    for (let at = 0; at < 100; at++)
      for (const said of [`question ${at}\n`, `answer ${at}\n`])
        expect(asks.filter((one) => one.includes(said))).toHaveLength(1)
    expect(asks.join()).not.toContain('left out')
  })
  test('200 large tool answers are summed up in one step, every word said kept and every cut told (lxorb/orden-issues#3154)', async () => {
    const turns = long(200).map((turn) => ({ ...turn, parts: [...turn.parts] }))
    const big = words.repeat(10)
    turns.forEach((turn, at) => {
      if (turn.draft) turn.draft.text = `question ${at}: the budget is ${at}00 CHF`
      else {
        const verb = at % 4 === 1 ? 'orden__read_note' : 'read_terminal'
        const page = (name: string) => `<untrusted source="${name}">\n${big}`
        const text = `first of ${at}. ${page('A')}</untrusted>\n${page('B')} last of ${at}.\n</untrusted>`
        const result = { text, images: [], error: false }
        const args = { path: `Notes/${at}.md`, start: at, content: at === 7 ? big : '' }
        const said = `decided on plan ${at}, still to do: ${at}.pdf`
        turn.parts = [
          { kind: 'tool', id: `t${at}`, verb, args, state: 'ok', result },
          { kind: 'text', text: said },
        ]
      }
    })
    const built = engine(CLAUDE)
    const on = thread(CLAUDE, { turns, usage: usage(200_000) })
    await built.compact(on, undefined, new AbortController().signal)
    expect(opened).toHaveLength(1)
    const seen = String(opened[0]?.said[0]?.text)
    expect(estimateText(seen)).toBeGreaterThan(140_000)
    expect(estimateText(seen)).toBeLessThan(170_000)
    const answered = (verb: string) => new RegExp(`${verb} answered\\)[^]*?</assistant>`).exec(seen)?.[0].length ?? 0
    expect(answered('read_note') * 2).toBeLessThan(answered('read_terminal'))
    turns.forEach((turn, at) => {
      if (turn.draft) {
        expect(seen).toContain(`<user>\n${turn.draft.text}\n</user>`)
        return
      }
      expect(seen).toContain(`decided on plan ${at}, still to do: ${at}.pdf`)
      expect(seen).toContain(`{"path":"Notes/${at}.md","start":${at},`)
      for (const end of ['first', 'last']) expect(seen).toContain(`${end} of ${at}.`)
    })
    expect(seen.match(/about \d+ of its \d+ tokens are left out here[^<]*<untrusted source="B">/g)).toHaveLength(200)
    expect(seen.match(/\[about \d+ tokens left out here\]/g)).toHaveLength(1)
  })
  test('what Claude Code sums up by itself is the chat’s summary too, and its session goes on (lxorb/orden-issues#3147)', async () => {
    const on = thread(CLAUDE, { turns: long(2) })
    const own = [
      JSON.stringify({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'auto' } }),
      JSON.stringify({
        type: 'user',
        isSynthetic: true,
        message: { content: [{ type: 'text', text: 'They spoke.' }] },
      }),
    ]
    answer = (_, said) => (said.kind === 'turn' ? [...own, ...claudeTurn('Herons wait.')] : [])
    const built = engine(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    expect(compactionIn(on.turns)).toEqual({ kind: 'summary', model: '', summary: 'They spoke.', upTo: 'm1' })
    expect(on.turns.at(-1)?.parts.filter((one) => one.kind === 'notice')).toHaveLength(1)
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(1)
  })
})
describe('a session let go', () => {
  test('Stop before the program was told anything ends at once, and the next message still tells it the chat', async () => {
    const halt = new AbortController()
    const given = [
      () => {
        queueMicrotask(() => halt.abort())
        return new Promise<string>(() => undefined)
      },
      () => Promise.resolve('Be brief.'),
    ]
    const built = createLocalEngine('claude-code', {
      provider: () => CLAUDE,
      answers: QUIET,
      instructions: () => given.shift()?.() ?? Promise.resolve(''),
    })
    const on = thread(CLAUDE)
    expect((await send(CLAUDE, on, 'one', built, halt.signal)).at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    answer = () => claudeTurn('ok')
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(1)
    expect(opened[0]?.said).toHaveLength(1)
    expect(opened[0]?.said[0]?.text).toMatch(/Be brief\.[^]*one[^]*two/)
  })
  test('Stop between the opening of a program and the first message has the next one open another, told both', async () => {
    const halt = new AbortController()
    const asked = () => {
      halt.abort()
      return QUIET.asked()
    }
    const built = createLocalEngine('claude-code', {
      provider: () => CLAUDE,
      answers: { ...QUIET, asked },
      instructions: () => Promise.resolve(''),
    })
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built, halt.signal)
    expect(opened.map((one) => one.said)).toEqual([[]])
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
    expect(opened[1]?.said[0]?.text).toMatch(/one[^]*two/)
  })
  test('a chat let go while it is summed up closes its program after the answer, and takes no steer before (lxorb/orden-issues#3153)', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE, { usage: { input: 0, cached: 0, output: 0, reasoning: 0, window: 1_000 } })
    const old = {
      id: 'm',
      role: 'model' as const,
      at: 0,
      parts: [{ kind: 'text' as const, text: 'Egrets wade. '.repeat(400) }],
    }
    on.turns.push(old)
    let steered: boolean | null = null
    answer = (_, said) => {
      if (said.kind === 'turn' && opened.length === 1) {
        void built.steer(on, 'wait').then((one) => (steered = one))
        built.release?.(on)
      }
      return said.kind === 'turn' ? claudeTurn('Herons wait.') : []
    }
    await send(CLAUDE, on, 'one', built)
    expect(compactionIn(on.turns)).toBeDefined()
    expect(steered).toBe(false)
    await vi.waitFor(() => expect(opened.at(-1)?.closed).toBe(true))
  })
  test('a program the app ended while its chat rested is opened again, told the whole chat (lxorb/orden-issues#3159)', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    await vi.waitFor(() => expect(opened[0]?.rests).toBe(true))
    const resting = opened[0]
    if (resting) resting.closed = true
    await send(CLAUDE, on, 'two', built)
    expect(opened).toHaveLength(2)
    expect(opened[1]?.said[0]?.text).toMatch(/one[^]*two/)
  })
  test('a message stopped before the program was told it reaches the program with the next one', async () => {
    const built = engine(CLAUDE)
    const on = thread(CLAUDE)
    await send(CLAUDE, on, 'one', built)
    await send(CLAUDE, on, 'two', built, AbortSignal.abort())
    expect(opened[0]?.said).toHaveLength(1)
    await send(CLAUDE, on, 'three', built)
    expect(opened).toHaveLength(2)
    expect(opened[1]?.said[0]?.text).toMatch(/one[^]*two[^]*three/)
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
    instructionsKept.set('Keep explanations short and concise.')
    try {
      await send(CLAUDE, on, 'one', built)
      expect(seedOf(0)).toContain("The reader's standing instructions:\nKeep explanations short and concise.")
      await send(CLAUDE, on, 'two', built)
      expect(opened).toHaveLength(1)
      instructionsKept.set('Answer in German.')
      await send(CLAUDE, on, 'three', built)
      expect(opened).toHaveLength(2)
      expect(seedOf(1)).toContain('Answer in German.')
      instructionsKept.set('')
      await send(CLAUDE, on, 'four', built)
      expect(seedOf(2)).not.toContain('standing instructions')
    } finally {
      instructionsKept.set('')
    }
  })
})

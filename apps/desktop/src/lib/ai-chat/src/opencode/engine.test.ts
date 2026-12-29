import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { EngineEvent, Thread, Turn } from '../../../ai-providers/src/api'
import { keeping, type Event, type Message, type Providers } from '../../../opencode-client/src/api'
import { windows } from '../../../platform/src/api'
import { agentMarks } from '../../../workspace/src/api'
import { openCodeAsks } from '../api'
import { openCodeSessions } from '../late'
import { OWN_TOOLS, SYSTEM } from '../chat/system'
import { createOpenCodeEngine, modelOf, type Client, type Wiring } from './engine'

const S = 'ses_1'
const tokens = { input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } }
const answer = {
  id: 'msg_a',
  sessionID: S,
  role: 'assistant',
  time: { created: 2 },
  agent: 'build',
  providerID: 'anthropic',
  modelID: 'claude',
  cost: 0,
  tokens,
}
const text = (said: string): Event => ({
  type: 'message.part.updated',
  properties: { part: { id: 'prt_w', sessionID: S, messageID: 'msg_a', type: 'text', text: said } },
})
const busy: Event = { type: 'session.status', properties: { sessionID: S, status: { type: 'busy' } } }
const idle: Event = { type: 'session.idle', properties: { sessionID: S } }
const heardOnce = {
  info: { id: 'msg_u', sessionID: S, role: 'user', time: { created: 1 } },
  parts: [],
} as unknown as Message
function thread(more: Partial<Thread> = {}): Thread {
  return {
    id: `t-${String(Math.random())}`,
    space: 'work',
    title: '',
    provider: 'p',
    model: 'anthropic/claude',
    effort: 'auto',
    mode: 'approve',
    turns: [],
    usage: { input: 0, cached: 0, output: 0, reasoning: 0, window: null },
    created: 1,
    updated: 1,
    ...more,
  }
}
function wired(script: (hear: (event: Event) => void) => void | Promise<void>, more: Partial<Client & Wiring> = {}) {
  let hear: (event: Event) => void = () => undefined
  const calls: unknown[][] = []
  const wiring: Client & Wiring = {
    session: (title) => (calls.push(['session', title]), Promise.resolve({ id: S })),
    ofChat: (id, chat) => (calls.push(['ofChat', id, chat]), Promise.resolve()),
    messages: (id) =>
      Promise.resolve(calls.filter((call) => call[0] === 'tell' && call[1] === id).map(() => heardOnce)),
    permissions: () => Promise.resolve([]),
    questions: () => Promise.resolve([]),
    prompt: async (...args) => {
      calls.push(['prompt', ...args])
      await Promise.resolve()
      void script(hear)
    },
    abort: (id) => (calls.push(['abort', id]), Promise.resolve(true)),
    busy: () => Promise.resolve(true),
    tell: (...args) => (calls.push(['tell', ...args]), Promise.resolve()),
    summarize: () => Promise.resolve(true),
    revert: (id, message) => (calls.push(['revert', id, message]), Promise.resolve()),
    providers: () =>
      Promise.resolve({
        all: [
          {
            id: 'anthropic',
            name: 'Anthropic',
            models: { claude: { id: 'claude', name: 'Claude', limit: { context: 200000, output: 8000 } } },
          },
          {
            id: 'openai',
            name: 'OpenAI',
            models: { gpt: { id: 'gpt', name: 'GPT', limit: { context: 128000, output: 8000 } } },
          },
        ],
        connected: ['anthropic'],
        default: {},
      }),
    ready: (preset) => (calls.push(['ready', preset]), Promise.resolve()),
    follow: (on) => {
      hear = on
      return Promise.resolve(() => undefined)
    },
    ...more,
  }
  const engine = createOpenCodeEngine(
    { provider: () => null, instructions: () => Promise.resolve('Be brief.') },
    wiring,
    wiring,
    () => 'notes',
  )
  return { engine, calls }
}
async function sent(engine: ReturnType<typeof wired>['engine'], one: Thread, signal = new AbortController().signal) {
  const events: EngineEvent[] = []
  await engine.send(one, { text: 'How do herons hunt?', attachments: [] }, (event) => events.push(event), signal)
  return events
}
const limit = { context: 200000, output: 8000 }
const zen: Providers = {
  all: [
    {
      id: 'opencode',
      name: 'OpenCode',
      models: {
        'big-pickle': { id: 'big-pickle', name: 'Big Pickle', limit, cost: { input: 0, output: 0 } },
        'beam-free': { id: 'beam-free', name: 'Beam Free', limit, cost: { input: 0, output: 0 } },
        'claude-sonnet-5': { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', limit, cost: { input: 3, output: 15 } },
      },
    },
    { id: 'anthropic', name: 'Anthropic', models: { claude: { id: 'claude', name: 'Claude', limit } } },
  ],
  connected: ['opencode', 'anthropic'],
  default: { opencode: 'big-pickle', anthropic: 'claude' },
}
const quiet = (hear: (event: Event) => void) => {
  hear(busy)
  hear(idle)
}
const asked = (calls: unknown[][]) => calls.filter((call) => call[0] === 'prompt').map((call) => call[3])
afterEach(() => keeping.show(false))
describe('models that may keep or train on your data (lxorb/orden-issues#1868)', () => {
  test('marks them in the model list with their policy', async () => {
    const { engine } = wired(() => undefined, { providers: () => Promise.resolve(zen) })
    const models = await engine.models({ id: 'p', kind: 'anthropic', name: 'P', model: 'm' })
    expect(models.map((one) => [one.id, one.keeps ?? null])).toEqual([
      [
        'opencode/big-pickle',
        'May be used to improve the model during its free period. How long it is kept is not stated.',
      ],
      ['opencode/beam-free', null],
      ['opencode/claude-sonnet-5', null],
      ['anthropic/claude', null],
    ])
  })
  test('a new chat never starts on one while the switch is off, and takes the first default that is not', async () => {
    const { engine, calls } = wired(quiet, { providers: () => Promise.resolve(zen) })
    const one = thread({ model: '' })
    await sent(engine, one)
    expect(one.model).toBe('anthropic/claude')
    expect(asked(calls)).toEqual([expect.objectContaining({ providerID: 'anthropic', modelID: 'claude' })])
  })
  test('a new chat left on one moves to the model chosen in Settings', async () => {
    const { engine, calls } = wired(quiet, {
      providers: () => Promise.resolve(zen),
      configured: () => 'opencode/beam-free',
    })
    const one = thread({ model: 'opencode/big-pickle' })
    await sent(engine, one)
    expect(one.model).toBe('opencode/beam-free')
    expect(asked(calls)).toEqual([expect.objectContaining({ providerID: 'opencode', modelID: 'beam-free' })])
  })
  test('a new chat stopped while OpenCode starts still leaves one with its next message', async () => {
    const stopper = new AbortController()
    const { engine, calls } = wired(quiet, {
      providers: () => Promise.resolve(zen),
      ready: () => {
        stopper.abort()
        return Promise.resolve()
      },
    })
    const one = thread({ model: 'opencode/big-pickle' })
    expect((await sent(engine, one, stopper.signal)).at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    await sent(engine, one)
    expect(asked(calls)).toEqual([expect.objectContaining({ providerID: 'anthropic', modelID: 'claude' })])
  })
  test.each([
    ['no other model is there', () => Promise.resolve({ ...zen, connected: [] })],
    ['the models cannot be listed', () => Promise.reject(new Error('no list'))],
  ])('a new chat on one sends nothing when %s', async (_, providers) => {
    const { engine, calls } = wired(quiet, { providers })
    const events = await sent(engine, thread({ model: 'opencode/big-pickle' }))
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'error' })
    expect(asked(calls)).toEqual([])
  })
  test('a chat already on one keeps it after the switch is turned off', async () => {
    const answered = (hear: (event: Event) => void) => {
      hear(busy)
      hear({
        type: 'message.updated',
        properties: { info: { ...answer, providerID: 'opencode', modelID: 'big-pickle' } },
      } as Event)
      hear(idle)
    }
    const { engine, calls } = wired(answered, { providers: () => Promise.resolve(zen) })
    const one = thread({ model: 'opencode/big-pickle' })
    keeping.show(true)
    await sent(engine, one)
    keeping.show(false)
    await sent(engine, one)
    expect(one.model).toBe('opencode/big-pickle')
    expect(asked(calls)).toEqual([
      expect.objectContaining({ providerID: 'opencode', modelID: 'big-pickle' }),
      expect.objectContaining({ providerID: 'opencode', modelID: 'big-pickle' }),
    ])
  })
  test('a chat another program answered does not go on with one while the switch is off', async () => {
    const { engine, calls } = wired(quiet, { providers: () => Promise.resolve(zen) })
    const usage = { input: 1, cached: 0, output: 1, reasoning: 0, window: null }
    const turns: Turn[] = [
      { id: 'a', role: 'model', at: 1, model: 'sonnet', usage, parts: [{ kind: 'text', text: 'Noted.' }] },
    ]
    await sent(engine, thread({ model: 'opencode/big-pickle', turns }))
    expect(asked(calls)).toEqual([expect.objectContaining({ providerID: 'anthropic', modelID: 'claude' })])
  })
})
describe('the OpenCode engine (#2470)', () => {
  test('asks OpenCode with the preset, agent, model and instructions, and streams the answer into a model turn', async () => {
    const { engine, calls } = wired((hear) => {
      hear(busy)
      hear({ type: 'message.updated', properties: { info: answer } } as Event)
      hear(text('By standing'))
      hear(text('By standing still.'))
      hear(idle)
    })
    const one = thread({ mode: 'full' })
    const events = await sent(engine, one)
    expect(calls).toContainEqual(['ready', 'full'])
    expect(calls).toContainEqual([
      'prompt',
      S,
      'How do herons hunt?',
      { agent: 'notes', system: expect.stringContaining('Be brief.'), providerID: 'anthropic', modelID: 'claude' },
    ])
    expect(one.turns.map((turn) => turn.role)).toEqual(['you', 'model'])
    expect(one.turns[1]?.parts).toEqual([{ kind: 'text', text: 'By standing still.' }])
    expect(one.title).toBe('How do herons hunt?')
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'end' })
  })
  test('gives OpenCode what is attached to a message with its words', async () => {
    const { engine, calls } = wired(quiet)
    const attachments = [{ label: 'Birds.md', text: 'Herons stand still.' }]
    await engine.send(thread(), { text: 'Why?', attachments }, () => undefined, new AbortController().signal)
    expect(calls.find((one) => one[0] === 'prompt')?.[2]).toBe(
      '<attached label="Birds.md">\nHerons stand still.\n</attached>\n\nWhy?',
    )
  })
  test('tells OpenCode what the other engines are told, and that notes change through Orden’s tools alone (lxorb/orden-issues#1959)', async () => {
    for (const mode of ['approve', 'auto', 'full'] as const) {
      const { engine, calls } = wired((hear) => {
        hear(busy)
        hear(idle)
      })
      await sent(engine, thread({ mode }))
      const prompt = calls.find((one) => one[0] === 'prompt')
      const system = (prompt?.[3] as { system?: string } | undefined)?.system ?? ''
      expect(system).toBe([SYSTEM[mode], OWN_TOOLS, 'Be brief.'].join('\n\n'))
      expect(system).toContain('The rest of this computer is in reach too')
      expect(system).toMatch(/edit_note[\s\S]*add_picture/)
    }
    expect(OWN_TOOLS).toContain('working folder')
    expect(OWN_TOOLS).toContain('orden_add_picture')
  })
  test('tells every window the permission OpenCode asks, at its tool, until the answer is over', async () => {
    let seen: unknown = null
    const { engine } = wired((hear) => {
      hear(busy)
      hear({ type: 'message.updated', properties: { info: answer } } as Event)
      hear({
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'prt_t',
            sessionID: S,
            messageID: 'msg_a',
            type: 'tool',
            callID: 'call_1',
            tool: 'bash',
            state: { status: 'running', input: { command: 'ls' } },
          },
        },
      })
      hear({
        type: 'permission.asked',
        properties: {
          id: 'per_1',
          sessionID: S,
          permission: 'bash',
          patterns: ['ls'],
          metadata: { command: 'ls' },
          always: [],
          tool: { messageID: 'msg_a', callID: 'call_1' },
        },
      })
      seen = agentMarks.asks
      hear(idle)
    })
    const one = thread()
    await sent(engine, one)
    expect(seen).toEqual([{ id: 'per_1', step: 'call_1', thread: one.id, summary: 'Run ls' }])
    expect(agentMarks.asks).toEqual([])
  })
  test('ends in OpenCode’s error, and stops through abort', async () => {
    const failing = wired((hear) => {
      hear({
        type: 'session.error',
        properties: { sessionID: S, error: { name: 'APIError', data: { message: 'Over the limit' } } },
      })
    })
    const events = await sent(failing.engine, thread())
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'error', error: 'Over the limit' })
    const halt = new AbortController()
    const stopping = wired((hear) => {
      hear(busy)
      halt.abort()
      const error = { name: 'MessageAbortedError', data: { message: 'The operation was aborted.' } }
      hear({ type: 'message.updated', properties: { info: { ...answer, error } } } as Event)
      hear(idle)
    })
    const one = thread()
    const stopped = await sent(stopping.engine, one, halt.signal)
    expect(stopping.calls).toContainEqual(['abort', S])
    expect(stopped.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    expect(one.turns.at(-1)?.parts).toEqual([{ kind: 'notice', code: 'stopped', text: '' }])
  })
  test('keeps one session per chat', async () => {
    const { engine, calls } = wired((hear) => {
      hear(busy)
      hear(idle)
    })
    const one = thread()
    await sent(engine, one)
    await sent(engine, one)
    expect(calls.filter((call) => call[0] === 'session')).toHaveLength(1)
  })
  const you = (id: string, text: string): Turn => ({
    id,
    role: 'you',
    at: 1,
    parts: [],
    draft: { text, attachments: [] },
  })
  const said = (id: string, text: string): Turn => ({ id, role: 'model', at: 1, parts: [{ kind: 'text', text }] })
  test('a chat OpenCode was not told to its end is told anew, once (lxorb/orden-issues#3350)', async () => {
    let made = 0
    const over = (hear: (event: Event) => void) => {
      const sessionID = String(calls.at(-1)?.[1])
      for (const one of [busy, idle]) hear({ ...one, properties: { ...one.properties, sessionID } } as Event)
    }
    const { engine, calls } = wired(over, {
      session: () => (calls.push(['session']), Promise.resolve({ id: `ses_${String(made++)}` })),
    })
    const asks = () => calls.splice(0).filter(([name]) => name !== 'ready' && name !== 'ofChat')
    const one = thread({ turns: [you('a', 'My cat is Miso'), said('b', 'Noted.')] })
    openCodeSessions.set(one.id, 'ses_from_before')
    await sent(engine, one)
    const [, told, prompt] = asks()
    expect(told).toEqual(['tell', 'ses_0', expect.stringMatching(/My cat is Miso[^]*Noted\./)])
    expect(prompt?.slice(0, 3)).toEqual(['prompt', 'ses_0', 'How do herons hunt?'])
    await sent(engine, one)
    expect(asks().map((call) => call.slice(0, 2))).toEqual([['prompt', 'ses_0']])
    one.turns.splice(1)
    await sent(engine, one)
    const again = asks()
    expect(again.map((call) => call.slice(0, 2))).toEqual([['session'], ['tell', 'ses_1'], ['prompt', 'ses_1']])
    expect(again[1]?.[2]).not.toContain('Noted.')
    one.turns = []
    await sent(engine, one)
    expect(asks().map((call) => call.slice(0, 2))).toEqual([['session'], ['prompt', 'ses_2']])
  })
  test('a chat longer than the model reads is told in parts, each summed up before the next', async () => {
    const summary = (at: number) =>
      ({ info: { ...answer, id: `msg_${String(at)}`, finish: 'stop' }, parts: [] }) as unknown as Message
    const { engine, calls } = wired(quiet, {
      messages: () =>
        Promise.resolve(calls.flatMap(([name], at) => (name === 'tell' || name === 'summarize' ? [summary(at)] : []))),
      summarize: (...args) => (calls.push(['summarize', ...args]), Promise.resolve(true)),
    })
    const words = ['one', 'two', 'three'].map((one) => `${one} ${'heron '.repeat(100_000)}`)
    await sent(engine, thread({ turns: words.map((one) => you(one.slice(0, 3), one)) }))
    const names = calls
      .map(([name]) => name)
      .filter((name) => name === 'tell' || name === 'summarize' || name === 'prompt')
    expect(names).toEqual(['tell', 'summarize', 'tell', 'summarize', 'tell', 'summarize', 'prompt'])
  })
  test('what OpenCode was told is unknown while it is asked, so a crash there tells it anew', async () => {
    const one = thread()
    const told: (string | undefined)[] = []
    const { engine } = wired((hear) => {
      told.push(openCodeSessions.told(one.id))
      quiet(hear)
    })
    await sent(engine, one)
    expect(told).toEqual([undefined])
    expect(openCodeSessions.told(one.id)).toContain(one.turns[0]?.id)
  })
  test('offers the models of the connected providers only, named by provider and model', async () => {
    const { engine } = wired(() => undefined)
    const models = await engine.models({ id: 'p', kind: 'anthropic', name: 'P', model: 'm' })
    expect(models.map((one) => [one.id, one.window])).toEqual([['anthropic/claude', 200000]])
  })
  test('reads the model as provider/model', () => {
    expect(modelOf('anthropic/claude-sonnet')).toEqual({ providerID: 'anthropic', modelID: 'claude-sonnet' })
    expect(modelOf('gpt')).toEqual({})
  })
})

describe('an answer always ends (lxorb/orden-issues#1743)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const half = (hear: (event: Event) => void) => {
    for (const one of [busy, { type: 'message.updated', properties: { info: answer } } as Event, text('Half')])
      hear(one)
  }
  const said = (info: object) => () =>
    Promise.resolve([
      {
        info: { ...answer, ...info },
        parts: [{ id: 'prt_w', sessionID: S, messageID: 'msg_a', type: 'text', text: 'Half and whole' }],
      },
    ] as Message[])
  async function lasting(more: Partial<Client & Wiring>, halt = new AbortController()) {
    let messages: Client['messages'] = () => Promise.resolve([])
    const { engine, calls } = wired(
      (hear) => {
        half(hear)
        messages = more.messages ?? messages
      },
      { ...more, messages: (id) => messages(id) },
    )
    const one = thread()
    const events: EngineEvent[] = []
    let over = false
    const sending = engine
      .send(one, { text: 'Hi', attachments: [] }, (event) => events.push(event), halt.signal)
      .then(() => (over = true))
    await vi.advanceTimersByTimeAsync(0)
    return { one, events, calls, sending, over: () => over }
  }
  test('it goes on for as long as OpenCode says it works', async () => {
    const { over } = await lasting({})
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(over()).toBe(false)
  })
  test('a slow OpenCode that misses one look goes on', async () => {
    let looks = 0
    const { over } = await lasting({
      busy: () => (looks++ % 2 ? Promise.resolve(true) : Promise.reject(new Error('slow'))),
    })
    await vi.advanceTimersByTimeAsync(600_000)
    expect(over()).toBe(false)
  })
  test('an OpenCode that died ends it as failed', async () => {
    const { one, events } = await lasting({ busy: () => Promise.reject(new Error('OpenCode is not running')) })
    await vi.advanceTimersByTimeAsync(11_000)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'error', error: 'OpenCode failed' })
    expect(one.turns.at(-1)?.parts.at(-1)).toMatchObject({ kind: 'notice', code: 'error' })
  })
  test('an OpenCode that hangs ends it as failed', async () => {
    const { events } = await lasting({ busy: () => new Promise(() => undefined) })
    await vi.advanceTimersByTimeAsync(131_000)
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'error' })
  })
  test('an end that was not heard is found, with the words missed', async () => {
    const { one, events } = await lasting({
      busy: () => Promise.resolve(false),
      messages: said({ time: { created: 2, completed: 9 } }),
    })
    await vi.advanceTimersByTimeAsync(11_000)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'end' })
    expect(one.turns.at(-1)?.parts).toEqual([{ kind: 'text', text: 'Half and whole' }])
  })
  test('an answer OpenCode left half done when it started again ends as failed', async () => {
    const { events } = await lasting({ busy: () => Promise.resolve(false), messages: said({}) })
    await vi.advanceTimersByTimeAsync(11_000)
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'error' })
  })
  test('Stop ends it as stopped once OpenCode took it, though it never says so', async () => {
    const halt = new AbortController()
    const { events } = await lasting({}, halt)
    halt.abort()
    await vi.advanceTimersByTimeAsync(11_000)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
  })
  test('a Stop OpenCode did not take is asked again, and the answer goes on until then (lxorb/orden-issues#2978)', async () => {
    const halt = new AbortController()
    let refused = 0
    const abort = vi.fn(() => (refused++ < 8 ? Promise.reject(new Error('503')) : Promise.resolve(true)))
    const { events } = await lasting({ abort }, halt)
    halt.abort()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(events.some((one) => one.type === 'done')).toBe(false)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    const asked = abort.mock.calls.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(abort).toHaveBeenCalledTimes(asked)
  })
  test('a Stop taken before the answer began is asked again once it has (lxorb/orden-issues#2978)', async () => {
    const halt = new AbortController()
    let works = false
    let tell: (event: Event) => void = () => undefined
    const cuts: boolean[] = []
    const script = (hear: typeof tell) => {
      tell = hear
    }
    const { engine } = wired(script, {
      busy: () => Promise.resolve(works),
      abort: () => {
        cuts.push(works)
        works = false
        return Promise.resolve(true)
      },
    })
    const events: EngineEvent[] = []
    void engine.send(thread(), { text: 'Hi', attachments: [] }, (event) => events.push(event), halt.signal)
    await vi.advanceTimersByTimeAsync(0)
    halt.abort()
    await vi.advanceTimersByTimeAsync(100)
    works = true
    tell(busy)
    await vi.advanceTimersByTimeAsync(11_000)
    expect([cuts, works]).toEqual([[false, true], false])
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
  })
  test('a Stop that OpenCode never answers ends as failed, not as stopped (lxorb/orden-issues#2978)', async () => {
    const halt = new AbortController()
    const gone = () => Promise.reject(new Error('gone'))
    const { events } = await lasting({ abort: gone, busy: gone }, halt)
    halt.abort()
    await vi.advanceTimersByTimeAsync(11_000)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'error', error: 'OpenCode failed' })
  })
  test('an OpenCode slow to begin is given a minute, then it ends as failed, whatever it answered before', async () => {
    const { engine } = wired(() => undefined, {
      busy: () => Promise.resolve(false),
      messages: said({ time: { created: 2, completed: 9 } }),
    })
    const events: EngineEvent[] = []
    const { signal } = new AbortController()
    void engine.send(thread(), { text: 'Hi', attachments: [] }, (event) => events.push(event), signal)
    await vi.advanceTimersByTimeAsync(55_000)
    expect(events.some((one) => one.type === 'done')).toBe(false)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'error' })
  })
  test('Stop while OpenCode starts ends it at once, and nothing is asked', async () => {
    const halt = new AbortController()
    const { events, calls } = await lasting({ ready: () => new Promise(() => undefined) }, halt)
    halt.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    expect(asked(calls)).toEqual([])
  })
})
describe('after OpenCode starts again (lxorb/orden-issues#2031)', () => {
  test('a message is asked once, in the mode it was sent in, right after OpenCode is ready', async () => {
    const { engine, calls } = wired(quiet, {
      ready: async (preset) => {
        calls.push(['ready', preset])
        one.mode = 'full'
        await Promise.resolve()
        calls.push(['up'])
      },
    })
    const one = thread({ mode: 'auto' })
    await sent(engine, one)
    const names = calls.map((call) => call[0])
    expect(names).toEqual(['ready', 'up', 'session', 'ofChat', 'ready', 'up', 'prompt'])
    expect(calls.filter((call) => call[0] === 'ready').map((call) => call[1])).toEqual(['auto', 'auto'])
    expect(asked(calls)).toEqual([expect.objectContaining({ system: expect.stringContaining(SYSTEM.auto) })])
  })
  test('an OpenCode that never gets ready ends it as failed, with the message kept to try again', async () => {
    const { engine, calls } = wired(quiet, { ready: () => Promise.reject(new Error('OpenCode is still busy')) })
    const one = thread()
    const events = await sent(engine, one)
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'error', error: 'OpenCode is still busy' })
    expect(one.turns[0]?.draft?.text).toBe('How do herons hunt?')
    expect(asked(calls)).toEqual([])
  })
})
describe('/compact (lxorb/orden-issues#2031)', () => {
  const info = { sessionID: S, time: { created: 1 } }
  const first = { info: { ...answer, id: 'msg_0', finish: 'stop' }, parts: [] }
  const part = { id: 'prt_c', sessionID: S, messageID: 'msg_c', type: 'compaction', auto: false }
  const compaction = { info: { ...info, id: 'msg_c', role: 'user' }, parts: [part] }
  const words = { id: 'prt_s', sessionID: S, messageID: 'msg_s', type: 'text', text: 'Herons wait.' }
  const summary = (more: object, parts: object[] = [words]) => ({
    info: { ...answer, id: 'msg_s', summary: true, ...more },
    parts,
  })
  const aborted = { error: { name: 'MessageAbortedError', data: { message: 'Aborted' } } }
  async function chatting(
    after: object,
    summarize: (end: () => void) => void,
    abort: () => void = () => undefined,
    parts?: object[],
  ) {
    let held: unknown[] = [first]
    const { engine, calls } = wired(quiet, {
      messages: () => Promise.resolve(held as Message[]),
      summarize: () =>
        new Promise((resolve) => {
          held = [first, compaction, summary(after, parts)]
          calls.push(['summarize'])
          summarize(() => resolve(true))
        }),
      abort: (id) => (calls.push(['abort', id]), abort(), Promise.resolve(true)),
      revert: (id, message) => ((held = [first]), calls.push(['revert', id, message]), Promise.resolve()),
    })
    const one = thread()
    await sent(engine, one)
    calls.length = 0
    return { engine, one, calls, names: () => calls.map((call) => call[0]) }
  }
  test('a whole one stays and is its summary, and one that left nothing is a failure (lxorb/orden-issues#3147)', async () => {
    const { signal } = new AbortController()
    const { engine, one, names } = await chatting({ finish: 'stop' }, (end) => end())
    const made = await engine.compact(one, undefined, signal)
    expect(made).toEqual({ kind: 'summary', model: one.model, summary: 'Herons wait.' })
    expect(names()).toEqual(['ready', 'summarize'])
    const refusing = wired(quiet, {
      messages: () => Promise.resolve([first] as unknown as Message[]),
      summarize: () => Promise.reject(new Error('Not now')),
    })
    await expect(refusing.engine.compact(one, undefined, signal)).rejects.toThrow('Not now')
    const empty = await chatting({ finish: 'stop' }, (end) => end(), undefined, [])
    await expect(empty.engine.compact(empty.one, undefined, signal)).rejects.toThrow('No answer')
    const unknown = { ...one, id: 'never-sent' }
    await expect(refusing.engine.compact(unknown, undefined, signal)).rejects.toThrow('Nothing to compact')
  })
  test('a stopped one is taken back before the next message is asked', async () => {
    const halt = new AbortController()
    let end: () => void = () => undefined
    const { engine, one, calls, names } = await chatting(
      aborted,
      (ends) => (end = ends),
      () => end(),
    )
    const compacting = expect(engine.compact(one, undefined, halt.signal)).rejects.toThrow('stopped')
    await vi.waitFor(() => expect(names()).toContain('summarize'))
    halt.abort()
    await compacting
    await sent(engine, one)
    expect(names()).toEqual(['ready', 'summarize', 'abort', 'abort', 'revert', 'ready', 'ready', 'prompt'])
    expect(calls).toContainEqual(['revert', S, 'msg_c'])
  })
  test('a failed one is taken back too, and says why', async () => {
    const { engine, one, names } = await chatting(
      { error: { name: 'APIError', data: { message: 'Over the limit' } } },
      (end) => end(),
    )
    await expect(engine.compact(one, undefined, new AbortController().signal)).rejects.toThrow('Over the limit')
    expect(names()).toContain('revert')
  })
  test('one cut off when Orden or OpenCode closed is taken back before the next message', async () => {
    let held: unknown[] = [first, compaction, summary({})]
    const { engine, calls } = wired(quiet, {
      messages: () => Promise.resolve(held as Message[]),
      revert: (id, message) => ((held = [first]), calls.push(['revert', id, message]), Promise.resolve()),
    })
    await sent(engine, thread())
    expect(calls.map((call) => call[0])).toEqual(['ready', 'session', 'ofChat', 'abort', 'revert', 'ready', 'prompt'])
  })
})
describe('what is asked while OpenCode answers (lxorb/orden-issues#1806)', () => {
  const begun = { type: 'message.updated', properties: { info: answer } } as Event
  const tool = (name: string, status = 'running'): Event =>
    ({
      type: 'message.part.updated',
      properties: {
        part: {
          id: 'prt_t',
          sessionID: S,
          messageID: 'msg_a',
          type: 'tool',
          callID: 'call_1',
          tool: name,
          state: { status, input: {}, output: 'done', metadata: {} },
        },
      },
    }) as Event
  const question: Event = {
    type: 'question.asked',
    properties: {
      id: 'que_1',
      sessionID: S,
      questions: [{ question: 'Which colour?', header: 'Colour', options: [{ label: 'Blue', description: '' }] }],
      tool: { messageID: 'msg_a', callID: 'call_1' },
    },
  }
  test('a question is shown while it waits, and stopping ends it as stopped with nothing left asking', async () => {
    const halt = new AbortController()
    let seen: unknown = null
    const { engine } = wired((hear) => {
      for (const one of [busy, begun, tool('question', 'pending'), question]) hear(one)
      seen = agentMarks.asks
      halt.abort()
      hear({
        type: 'session.error',
        properties: { sessionID: S, error: { name: 'MessageAbortedError', data: { message: 'Aborted' } } },
      })
      hear(idle)
    })
    const one = thread()
    const events = await sent(engine, one, halt.signal)
    expect(seen).toMatchObject([{ id: 'que_1', step: 'call_1', thread: one.id }])
    expect(agentMarks.asks).toEqual([])
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
    expect(one.turns[1]?.parts).toEqual([
      { kind: 'tool', id: 'call_1', verb: 'question', args: {}, state: 'error' },
      { kind: 'notice', code: 'stopped', text: '' },
    ])
  })
  test('a window that opens later shows it too, until it is over or the window that asked is gone (lxorb/orden-issues#3307)', async () => {
    onTestFinished((await openCodeAsks()).hearAsks())
    vi.resetModules()
    const later = await (await import('../api')).openCodeAsks()
    const { agentMarks: marks } = await import('../../../workspace/src/api')
    const { windows: line } = await import('../../../platform/src/api')
    const shown = (...ids: string[]) => vi.waitFor(() => expect(marks.asks.map((one) => one.id)).toEqual(ids))
    const { engine } = wired(async (hear) => {
      for (const one of [busy, begun, tool('question', 'pending'), question]) hear(one)
      let greeted = false
      line.hear('here', () => (greeted = true))
      await vi.waitFor(() => expect(greeted).toBe(true))
      onTestFinished(later.hearAsks())
      await shown('que_1')
      windows.say('bye')
      await shown()
      onTestFinished(later.hearAsks())
      await shown('que_1')
      hear(idle)
    })
    await sent(engine, thread())
    await shown()
  })
  test('a helper going idle or failing does not end the answer', async () => {
    const { engine } = wired((hear) => {
      hear(busy)
      hear({
        type: 'session.created',
        properties: { info: { id: 'ses_h', parentID: S, title: '', time: { created: 1, updated: 1 } } },
      })
      hear(begun)
      hear({ type: 'session.idle', properties: { sessionID: 'ses_h' } })
      hear({ type: 'session.error', properties: { sessionID: 'ses_h', error: { name: 'Failed' } } })
      hear(text('Still here.'))
      hear(idle)
    })
    const one = thread()
    expect((await sent(engine, one)).at(-1)).toEqual({ type: 'done', stop: 'end' })
    expect(one.turns[1]?.parts).toEqual([{ kind: 'text', text: 'Still here.' }])
  })
})

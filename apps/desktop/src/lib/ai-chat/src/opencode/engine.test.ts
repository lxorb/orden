import { afterEach, describe, expect, test, vi } from 'vitest'
import type { EngineEvent, Thread } from '../../../ai-providers/src/api'
import { keeping, type Event, type Providers } from '../../../opencode-client/src/api'
import { OWN_TOOLS, SYSTEM } from '../chat/system'
import { createOpenCodeEngine, modelOf, presetOf, type Wiring } from './engine'

vi.stubGlobal('localStorage', new Map() as unknown)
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
function wired(script: (hear: (event: Event) => void) => void | Promise<void>, more: Partial<Wiring> = {}) {
  let hear: (event: Event) => void = () => undefined
  const calls: unknown[][] = []
  const wiring: Wiring = {
    session: (title) => (calls.push(['session', title]), Promise.resolve({ id: S })),
    messages: () => Promise.resolve([]),
    permissions: () => Promise.resolve([]),
    prompt: async (...args) => {
      calls.push(['prompt', ...args])
      await Promise.resolve()
      void script(hear)
    },
    abort: (id) => (calls.push(['abort', id]), Promise.resolve(true)),
    summarize: () => Promise.resolve(true),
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
    () => 'plan',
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
  test('a chat already on one keeps it after the switch is turned off', async () => {
    const { engine, calls } = wired(quiet, { providers: () => Promise.resolve(zen) })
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
      { agent: 'plan', system: expect.stringContaining('Be brief.'), providerID: 'anthropic', modelID: 'claude' },
    ])
    expect(one.turns.map((turn) => turn.role)).toEqual(['you', 'model'])
    expect(one.turns[1]?.parts).toEqual([{ kind: 'text', text: 'By standing still.' }])
    expect(one.title).toBe('How do herons hunt?')
    expect(events.at(-1)).toEqual({ type: 'done', stop: 'end' })
  })
  test('tells OpenCode what the other engines are told, and that its own tools stay in its folder (lxorb/orden-issues#1959)', async () => {
    for (const mode of ['approve', 'auto', 'full', 'plan'] as const) {
      const { engine, calls } = wired((hear) => {
        hear(busy)
        hear(idle)
      })
      await sent(engine, thread({ mode }))
      const prompt = calls.find((one) => one[0] === 'prompt')
      const system = (prompt?.[3] as { system?: string } | undefined)?.system ?? ''
      expect(system).toBe([SYSTEM[mode], OWN_TOOLS, 'Be brief.'].join('\n\n'))
      expect(system).toContain('notes, notebooks and pictures, never of folders, files or paths')
      if (mode !== 'plan') expect(system).toMatch(/edit_note[\s\S]*add_picture/)
    }
    expect(OWN_TOOLS).toContain('working folder')
    expect(OWN_TOOLS).toContain('orden_add_picture')
  })
  test('shows a permission OpenCode asks as an asking tool with its id', async () => {
    let seen: Thread['turns'] = []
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
      seen = structuredClone(one.turns)
      hear(idle)
    })
    const one = thread()
    await sent(engine, one)
    expect(seen[1]?.parts[0]).toMatchObject({
      kind: 'tool',
      verb: 'bash',
      state: 'asking',
      result: { approval: 'per_1', asks: 'Run ls' },
    })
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
      hear(idle)
    })
    const stopped = await sent(stopping.engine, thread(), halt.signal)
    expect(stopping.calls).toContainEqual(['abort', S])
    expect(stopped.at(-1)).toEqual({ type: 'done', stop: 'stopped' })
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
  test('offers the models of the connected providers only, named by provider and model', async () => {
    const { engine } = wired(() => undefined)
    const models = await engine.models({ id: 'p', kind: 'anthropic', name: 'P', model: 'm' })
    expect(models.map((one) => [one.id, one.window])).toEqual([['anthropic/claude', 200000]])
  })
  test('reads the preset from the chat’s mode and the model as provider/model', () => {
    expect([presetOf('approve'), presetOf('auto'), presetOf('full'), presetOf('plan')]).toEqual([
      'approve',
      'auto',
      'full',
      'approve',
    ])
    expect(modelOf('anthropic/claude-sonnet')).toEqual({ providerID: 'anthropic', modelID: 'claude-sonnet' })
    expect(modelOf('gpt')).toEqual({})
  })
})

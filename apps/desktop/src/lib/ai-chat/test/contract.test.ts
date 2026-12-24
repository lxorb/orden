import { beforeEach, describe, expect, test, vi } from 'vitest'
import { askPart, chatReplies, chatsUnread, helperRun, lookAtLaunch, type Panel, sidebarParts } from '../src/api'
import { type Answer, type AnswerEvent, cutBy, isLive, nextAnswer } from '../src/store/answer'

const LOCAL = {
  id: 'compatible-1',
  kind: 'compatible',
  name: 'Ollama',
  model: 'llama',
  baseUrl: 'http://x',
} as const
const world = vi.hoisted((): { parent: unknown; children: unknown[] } => ({ parent: null, children: [] }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    active: null,
    spaces: [{ id: 'Notes', root: '/n' }],
    activeSpace: { id: 'Notes' },
    activeSpaceId: 'Notes',
    notes: [],
    documents: [],
    leftOutOf: () => [],
    noteText: () => Promise.resolve(null),
    fileOps: { follow: () => () => undefined },
  },
  agentMarks: { open: null },
}))
vi.mock('../../gates/src/api', () => ({ chatsOn: () => true }))
const programs = vi.hoisted(() => ({ released: [] as string[] }))
vi.mock('../src/store/setup', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  engineOf: () =>
    Promise.resolve({
      models: () => Promise.resolve([]),
      send: () => Promise.resolve(),
      steer: () => Promise.resolve(false),
      compact: () => Promise.resolve(),
      release: (thread: { id: string }) => void programs.released.push(thread.id),
    }),
}))
const providerFetched = vi.hoisted(() => [] as string[])
const invoked = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[])
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  invoke: (command: string, args: Record<string, unknown>) => {
    invoked.push({ command, args })
    if (command === 'agents_answer' && args.id === 'q-gone') return Promise.reject(new Error('no such question'))
    if (command === 'ai_cli_open') programLine.out = args.output as { onmessage: (value: unknown) => void }
    if (command === 'ai_cli_say' && (args.say as { kind?: string }).kind === 'turn') {
      setTimeout(() => {
        for (const line of PROGRAM_ANSWER) programLine.out?.onmessage({ kind: 'line', line })
      }, 0)
    }
    return Promise.resolve({ content: [], isError: false })
  },
}))
const programLine = vi.hoisted(() => ({ out: null as { onmessage: (value: unknown) => void } | null }))
const PROGRAM_ANSWER = vi.hoisted(() => [
  JSON.stringify({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Herons wait.' } },
  }),
  JSON.stringify({ type: 'result', subtype: 'success', is_error: false }),
])
vi.mock('../../crate/src/native', () => ({
  Channel: class {
    onmessage: (value: unknown) => void = () => undefined
  },
}))
vi.mock('../../ai-providers/src/keys', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  readKey: () => Promise.resolve('sk-test'),
}))
vi.mock('../../ai-providers/src/api', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  providerFetch: (url: string, init?: RequestInit) => {
    providerFetched.push(url)
    return fetch(url, init)
  },
  ai: (() => {
    const local = { id: 'compatible-1', kind: 'compatible', name: 'Ollama', model: 'llama', baseUrl: 'http://x' }
    const login = () => Promise.resolve('claude-code/')
    return { providers: [local], provider: () => local, providerFor: () => local, login }
  })(),
  usable: () => true,
}))
const rewinds = vi.hoisted(() => [] as unknown[])
vi.mock('../src/review/index', () => ({
  editMessage: () => Promise.resolve(),
  lastMessage: () => null,
  openRewind: (...args: unknown[]) => void rewinds.push(args),
  switchBranch: () => true,
}))
vi.mock('../src/commands/found', () => ({
  rootOfSpace: () => '/n',
  foundNamed: () => Promise.resolve(null),
  wordsOf: () => Promise.resolve(''),
}))
vi.mock('../src/store/chat.svelte', () => ({
  chat: {
    threadOf: (id: string) => ((world.parent as { id: string } | null)?.id === id ? world.parent : null),
    loadModels: () => Promise.resolve([]),
    adopt: () => undefined,
    turn: (thread: unknown) => {
      world.children.push(thread)
      return Promise.resolve({ stop: 'end', turn: null })
    },
  },
}))
beforeEach(() => {
  world.parent = null
  world.children.length = 0
})
describe('the unread mark', () => {
  test('stays off while there is no space to look in', async () => {
    await lookAtLaunch([])
    expect(chatsUnread.any).toBe(false)
  })
  test('is what the Ask panel’s sidebar part says, beside its archive, new chat and threads tools', () => {
    expect(askPart.unread?.()).toBe(false)
    chatsUnread.any = true
    expect(askPart.unread?.()).toBe(true)
    chatsUnread.any = false
    expect(askPart.tools?.map((one) => [one.id, one.label, one.command])).toEqual([
      ['archive-chat', 'Archive chat', undefined],
      ['new-chat', 'New chat', undefined],
      ['threads', 'Chats', 'app.ask'],
    ])
    expect(askPart.tools?.[0]?.shown?.()).toBe(false)
    expect(typeof askPart.toTab).toBe('function')
  })
})
describe('a reply drafted for a chat', () => {
  test('sends nothing while no module lends the chats', async () => {
    const { draftReply } = await chatReplies()
    const sent: string[] = []
    const panel = { send: (text: string) => void sent.push(text) } as Partial<Panel> as Panel
    const thread = { id: 't1', turns: [] } as unknown as Parameters<typeof draftReply>[1]
    await expect(draftReply(panel, thread, 'c1', 'say yes')).resolves.toBe(false)
    expect(sent).toEqual([])
  })
})
describe('an answer naming a path on another host', () => {
  const ELSEWHERE = [
    '\\\\server\\share\\a.md',
    '//server/share/a.md',
    '\\/server/share',
    '/\\server\\share',
    '\\\\?\\UNC\\server\\share\\a.md',
    '\\\\.\\UNC\\server\\share',
    'file://server/share/a.md',
    'file:///C:/a.md',
  ]
  test('is never a link, nor placed anywhere, on any system, in words or in code', async () => {
    const { placeOf, withPaths } = await import('../src/store/paths')
    for (const system of ['windows', 'macos', 'linux']) {
      const here = {
        root: system === 'windows' ? 'C:\\Notes' : '/Users/me/Notes',
        system,
        spaces: [{ root: system === 'windows' ? 'C:\\Notes' : '/Users/me/Notes' }],
        holds: () => true,
        opens: () => true,
        reveals: true,
      }
      for (const path of ELSEWHERE) {
        const written = path.replace(/&/g, '&amp;')
        expect(withPaths(`<p>${written}</p><p><code>${written}</code></p>`, here)).not.toContain('data-path')
        expect(placeOf(path, here, system === 'windows' ? 'C:\\Users\\me' : '/Users/me')).toBeNull()
      }
    }
  })
})
describe('a helper', () => {
  test('never reaches a tool its parent chat may not, nor works in a wider mode', async () => {
    const { newThread } = await import('../src/chat/threads')
    const parent = {
      ...newThread('Notes', LOCAL.id, 'llama', 'auto', 'approve'),
      without: ['browser_open', 'edit_note'],
      only: ['read_note', 'edit_note', 'list_tasks'],
    }
    world.parent = parent
    const { runAgent } = await helperRun()
    const said = await runAgent({ prompt: 'Find the herons.' }, { thread: parent.id, mode: 'full' })
    expect(said).not.toHaveProperty('refused')
    const child = world.children[0] as typeof parent
    expect(child.parent).toBe(parent.id)
    expect(child.mode).toBe('approve')
    expect(child.without).toEqual(expect.arrayContaining(['browser_open', 'edit_note']))
    expect(child.only).toEqual(['read_note', 'edit_note', 'list_tasks'])
    const listed: string[][] = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      if (url.includes('/models')) return Promise.resolve(new Response(JSON.stringify({ data: [{ id: 'llama' }] })))
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
        tools?: { function: { name: string } }[]
      }
      listed.push((body.tools ?? []).map((one) => one.function.name))
      const said = [
        { choices: [{ delta: { content: 'Herons.' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ]
      return Promise.resolve(
        new Response(said.map((one) => `data: ${JSON.stringify(one)}\n\n`).join('') + 'data: [DONE]\n\n'),
      )
    })
    const { createApiEngine } = await import('../src/chat/engine')
    const tool = (name: string) => ({ name, description: name, inputSchema: { type: 'object' } })
    const engine = createApiEngine({
      provider: (id) => (id === LOCAL.id ? LOCAL : null),
      tools: {
        list: () =>
          Promise.resolve({
            instructions: '',
            tools: [tool('read_note'), tool('browser_open'), tool('edit_note'), tool('run_terminal')],
          }),
        call: () => Promise.resolve({ text: '', images: [], error: false }),
        context: () => Promise.resolve(''),
      },
    })
    await engine.send(
      child,
      { text: 'Find the herons.', attachments: [] },
      () => undefined,
      new AbortController().signal,
    )
    vi.unstubAllGlobals()
    expect(listed).toEqual([['read_note']])
  })
})
describe('a chat that runs', () => {
  const real = () => vi.importActual<typeof import('../src/store/chat.svelte')>('../src/store/chat.svelte')
  async function opened() {
    const { chat } = await real()
    const { newThread } = await import('../src/chat/threads')
    const thread = newThread('Notes', LOCAL.id, 'llama', 'auto', 'approve')
    thread.turns = [{ id: 'u1', role: 'you', at: 1, parts: [], draft: { text: 'Herons?', attachments: [] } }]
    chat.adopt(thread, true)
    return { chat, thread }
  }
  test('refuses a rewind and another branch while it answers', async () => {
    const { chat, thread } = await opened()
    rewinds.length = 0
    chat.running = [thread.id]
    expect(chat.answers(thread)).toBe(true)
    chat.rewind('u1')
    expect(chat.switchBranch(thread, 'u1', 1)).toBe(false)
    expect(rewinds).toEqual([])
    chat.running = []
    expect(chat.switchBranch(thread, 'u1', 1)).toBe(true)
    chat.rewind('u1')
    expect(rewinds).toHaveLength(1)
  })
})
test('every step from every state of an answer holds to its rules', () => {
  const sent = { text: 'Why do herons stand?', attachments: [] }
  const kept = Promise.resolve()
  const events: AnswerEvent[] = [
    { type: 'begin', stopper: new AbortController(), sent, follows: true },
    { type: 'claimed' },
    { type: 'asked' },
    { type: 'lost' },
    { type: 'stop' },
    { type: 'end', until: null },
    { type: 'end', until: 7 },
    { type: 'keeping', kept },
    { type: 'kept', kept },
    { type: 'wait' },
    { type: 'unwait' },
    { type: 'forget' },
  ]
  const untilOf = (one: Answer | undefined) => (one && 'until' in one ? one.until : undefined)
  const keyOf = (one: Answer | undefined) =>
    JSON.stringify(one, (name, value: unknown) => (name === 'stopper' ? undefined : value))
  const seen = new Map<string, Answer | undefined>([[keyOf(undefined), undefined]])
  for (const [, was] of seen) {
    for (const event of events) {
      const now = nextAnswer(was, event)
      const said = `${keyOf(was)} ${event.type}`
      const cuts = event.type === 'stop' || event.type === 'lost'
      if (isLive(was)) {
        expect(isLive(now), said).toBe(event.type !== 'end')
        if (isLive(now)) {
          const { stopped, lost } = cutBy(was)
          expect(now.stopper, said).toBe(was.stopper)
          expect(cutBy(now), said).toMatchObject({
            stopped: stopped || event.type === 'stop',
            lost: lost || event.type === 'lost',
          })
          if (event.type === 'keeping' || event.type === 'kept')
            expect(now.after, said).toBe(event.type === 'keeping' ? kept : null)
          else expect(now.after, said).toBe(was.after)
          expect(now.sent, said).toBe(event.type === 'asked' ? null : was.sent)
          const claims = event.type === 'claimed' && was.at === 'sending'
          expect(now.at, said).toBe(cuts ? 'stopping' : claims ? 'answering' : was.at)
        } else expect(untilOf(now), said).toBe(event.type === 'end' && event.until !== null ? event.until : undefined)
      } else {
        expect(isLive(now), said).toBe(event.type === 'begin')
        if (!isLive(now)) expect(untilOf(now), said).toBe(event.type === 'forget' ? undefined : untilOf(was))
        if (event.type === 'keeping') expect(now, said).toMatchObject({ kept })
        if (untilOf(was) !== undefined && event.type === 'wait') expect(now?.at, said).toBe('waiting')
        if (event.type !== 'wait' && event.type !== 'begin' && event.type !== 'forget' && was?.at === 'limited')
          expect(now?.at, said).toBe('limited')
      }
      seen.set(keyOf(now), now)
    }
  }
  expect([...seen.values()].map((one) => one?.at)).toEqual(
    expect.arrayContaining([undefined, 'sending', 'answering', 'stopping', 'ended', 'limited', 'waiting']),
  )
})
describe('a helper started for a chat in another window', () => {
  test('keeps out every tool its chat keeps out, uses only what its chat may, and works in its chat’s space', async () => {
    world.parent = null
    world.children.length = 0
    const { runAgent } = await helperRun()
    const said = await runAgent(
      { prompt: 'Find the herons.' },
      {
        thread: 'chat-in-window-2',
        mode: 'approve',
        without: ['edit_note'],
        only: ['read_note', 'edit_note'],
        space: 'Notes',
      },
    )
    expect(said).not.toHaveProperty('refused')
    expect(world.children[0]).toMatchObject({
      parent: 'chat-in-window-2',
      mode: 'approve',
      only: ['read_note', 'edit_note'],
      space: 'Notes',
    })
    expect((world.children[0] as { without?: string[] }).without).toContain('edit_note')
    const refused = await runAgent(
      { prompt: 'Find the herons.' },
      { thread: 'chat-in-window-2', mode: 'approve', space: 'Gone' },
    )
    expect(refused).toHaveProperty('refused')
  })
  test('and every call a chat makes tells the crate what that chat keeps out, may use and works in', async () => {
    const { crateTools } = await import('../src/chat/tools')
    invoked.length = 0
    await crateTools.call(
      LOCAL,
      'approve',
      'edit_note',
      { path: 'a.md' },
      {
        id: 't1',
        space: 'Notes',
        without: ['browser_open'],
        only: ['read_note'],
      },
    )
    expect(invoked.find((one) => one.command === 'ai_agent_call')?.args).toMatchObject({
      thread: 't1',
      space: 'Notes',
      without: ['browser_open'],
      only: ['read_note'],
    })
  })
})
describe('a turn and the failures it survives', () => {
  const words = (content: string) => ({ choices: [{ delta: { content } }] })
  const streamed = (...events: unknown[]) =>
    new Response(events.map((one) => `data: ${JSON.stringify(one)}\n\n`).join(''))
  const finished = () => streamed(words('Herons.'), { choices: [{ delta: {}, finish_reason: 'stop' }] })
  const failed = (status: number, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify({ error: { message: `refused ${String(status)}` } }), { status, headers })
  async function turn(replies: (() => Response)[], signal = new AbortController().signal) {
    const { pacing } = await import('../src/chat/request')
    const waits: number[] = []
    const sleep = pacing.sleep
    pacing.sleep = (ms) => {
      waits.push(ms)
      return ms > 10_000 ? sleep(ms) : Promise.resolve()
    }
    const asked: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('/models')) return Promise.resolve(new Response(JSON.stringify({ data: [{ id: 'llama' }] })))
      asked.push(url)
      const next = replies.shift()
      if (!next) return Promise.reject(new Error('asked once too often'))
      return Promise.resolve().then(next)
    })
    const { createApiEngine } = await import('../src/chat/engine')
    const { newThread } = await import('../src/chat/threads')
    const engine = createApiEngine({
      provider: (id) => (id === LOCAL.id ? LOCAL : null),
      tools: {
        list: () => Promise.resolve({ instructions: '', tools: [] }),
        call: () => Promise.resolve({ text: '', images: [], error: false }),
        context: () => Promise.resolve(''),
      },
    })
    const heard: { type: string; stop?: string }[] = []
    try {
      await engine.send(
        newThread('Notes', LOCAL.id, 'llama', 'auto', 'approve'),
        { text: 'Herons?', attachments: [] },
        (event) => heard.push(event),
        signal,
      )
    } finally {
      vi.unstubAllGlobals()
      pacing.sleep = sleep
    }
    return { stop: heard.at(-1)?.stop, asked: asked.length, waits }
  }
  test.each([529, 429, 503, 408, 409])('goes on after a %i that came before any of the answer', async (status) => {
    expect(await turn([() => failed(status), finished])).toMatchObject({ stop: 'end', asked: 2 })
  })
  test('goes on after a network that failed before any of the answer', async () => {
    const unreachable = () => {
      throw new TypeError('Failed to fetch')
    }
    expect(await turn([unreachable, finished])).toMatchObject({ stop: 'end', asked: 2 })
  })
  test.each([400, 401])('ends in an error at once on a %i', async (status) => {
    expect(await turn([() => failed(status), finished])).toMatchObject({ stop: 'error', asked: 1 })
  })
  test('waits as long as the provider says', async () => {
    expect(await turn([() => failed(429, { 'retry-after': '2' }), finished])).toMatchObject({ waits: [2_000] })
  })
  test('ends as stopped, at once and asking nothing more, when stopped while it waits', async () => {
    const stopper = new AbortController()
    const busy = () => {
      setTimeout(() => stopper.abort(), 50)
      return failed(429, { 'retry-after': '60' })
    }
    const ended = await turn([busy, finished], stopper.signal)
    expect(ended).toMatchObject({ stop: 'stopped', asked: 1 })
  })
  test('ends in an error, never asked again, when the answer is cut after it began', async () => {
    expect(await turn([() => streamed(words('Her')), finished])).toMatchObject({ stop: 'error', asked: 1 })
  })
})
describe('a helper that ends', () => {
  test('lets its program session go, whether it is done, failed or stopped', async () => {
    await vi.importActual<typeof import('../src/store/chat.svelte')>('../src/store/chat.svelte')
    const { helpers } = await import('../src/helpers/helpers.svelte')
    const ends: ((stop: 'end' | 'error') => void)[] = []
    const roads = {
      offered: () => Promise.resolve([{ provider: LOCAL, models: [] }]),
      run: (_thread: unknown, _text: string, signal: AbortSignal) =>
        new Promise<{ stop: 'end' | 'error' | 'stopped'; turn: null }>((done) => {
          ends.push((stop) => done({ stop, turn: null }))
          signal.addEventListener('abort', () => done({ stop: 'stopped', turn: null }))
        }),
    }
    const ask = {
      parent: null,
      space: 'Notes',
      prompt: 'Look',
      description: 'look',
      model: '',
      mode: 'approve' as const,
    }
    const started = await Promise.all([helpers.start(ask, roads), helpers.start(ask, roads), helpers.start(ask, roads)])
    const ids = started.map((one) => ('id' in one ? one.id : ''))
    ends[0]?.('end')
    ends[1]?.('error')
    helpers.stop(ids[2] ?? '')
    await vi.waitFor(() => expect(programs.released).toEqual(expect.arrayContaining(ids)))
  })
})
describe('a request to an AI provider', () => {
  test('leaves through providerFetch, and nothing in the module calls fetch itself', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const source = join(import.meta.dirname, '../src')
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return files(path)
        return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
      })
    const bare = files(source).filter((path) => /(?<![\w.])fetch\(/.test(readFileSync(path, 'utf8')))
    expect(bare).toEqual([])
    const { request } = await import('../src/chat/request')
    providerFetched.length = 0
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}')))
    try {
      const signed = LOCAL as Parameters<typeof request>[0]
      await request(signed, 'http://x/v1/chat/completions', { body: '{}' }, new AbortController().signal)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(providerFetched).toEqual(['http://x/v1/chat/completions'])
  })
})
describe('the reader’s standing instructions', () => {
  test('are kept through the keptInstructions door, said under their own line, and nothing once cleared', async () => {
    const { keptInstructions } = await import('../src/api')
    const { instructionsKept, standingInstructions } = await keptInstructions()
    instructionsKept.set('Keep explanations short and concise.')
    expect(standingInstructions()).toBe("The reader's standing instructions:\nKeep explanations short and concise.")
    instructionsKept.set('')
    expect(instructionsKept.text).toBe('')
    expect(standingInstructions()).toBe('')
  })
})
describe('an answer to a question an agent asked', () => {
  test('says whether it went through, and hands Always to the owner of the question with the answer', async () => {
    const { crateAnswers } = await sidebarParts()
    invoked.length = 0
    expect(await crateAnswers.answer('q1', true, true)).toBe(true)
    expect(invoked.filter((one) => one.command === 'agents_answer').map((one) => one.args)).toEqual([
      { id: 'q1', allow: true, always: 'thread' },
    ])
    expect(await crateAnswers.answer('q-gone', true)).toBe(false)
    expect(await crateAnswers.answer('ask_1', true)).toBe(false)
    expect(await crateAnswers.answer('ask_1', false)).toBe(true)
  })
})

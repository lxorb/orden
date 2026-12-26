import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { elapse } from '../../../../../test/effects/settle'

const disk = new Map<string, { head: unknown; body: string }>()
const writes: string[] = []
const carried: Record<string, unknown>[] = []
const reads: string[] = []
let carrying: Promise<void> = Promise.resolve()
let slowly: Promise<void> = Promise.resolve()
vi.mock('../../../platform/src/tauri', () => ({
  isNative: true,
  isDesktop: true,
  invoke: async (command: string, args: Record<string, unknown>) => {
    const key = `${String(args.space)}/${String(args.id)}`
    switch (command) {
      case 'ai_thread_write':
        await slowly
        writes.push(String(args.body))
        disk.set(key, { head: JSON.parse(String(args.body)), body: String(args.body) })
        return null
      case 'ai_thread_read':
        reads.push(key)
        return disk.get(key)?.body ?? null
      case 'agents_keep_always':
        carried.push(args)
        await carrying
        return null
      case 'ai_threads_list':
        return [...disk.entries()].filter(([at]) => at.startsWith(`${String(args.space)}/`)).map(([, one]) => one.head)
      case 'ai_thread_delete':
        disk.delete(key)
        return null
      default:
        throw new Error(command)
    }
  },
}))
const beside = vi.hoisted(() => ({}) as { other: import('../../../platform/src/api').Windows })
vi.mock('../../../platform/src/windows', async (original) => {
  const { Windows } = await original<typeof import('../../../platform/src/windows')>()
  const ends: {
    onmessage: ((event: MessageEvent<unknown>) => void) | null
    postMessage(m: unknown): void
  }[] = []
  const end = () => {
    const line = {
      onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
      postMessage: (message: unknown) => {
        for (const one of ends) {
          if (one !== line) one.onmessage?.({ data: message } as MessageEvent<unknown>)
        }
      },
    }
    ends.push(line)
    return line
  }
  const [mine, theirs] = [end(), end()]
  beside.other = new Windows(() => theirs)
  return { windows: new Windows(() => mine) }
})
const { answerFreed, claimAnswer, unclaimAnswer } = await import('./claims')
const { other } = beside
const { headOf, threadIn } = await import('./thread-file')
const {
  branchThread,
  chatsOf,
  deleteThread,
  findParents,
  keepOwed,
  keepThread,
  listThreads,
  newThread,
  otherWindowDeleted,
  readThread,
  storedThread,
  unreadOf,
  writeThread,
} = await import('./threads')
const { COMPACTED, compactionIn, toldTurn } = await import('./transcript')
import type { Thread } from '../../../ai-providers/src/api'
function had(): Thread {
  const thread = newThread('space-1', 'anthropic', 'claude-opus-5-5', 'high', 'full')
  thread.title = 'Herons'
  thread.turns = [
    {
      id: 'y1',
      role: 'you',
      at: 1,
      draft: { text: 'What is in Birds.md?', attachments: [] },
      parts: [],
      effort: 'high',
    },
    {
      id: 'm1',
      role: 'model',
      at: 2,
      model: 'claude-opus-5-5',
      parts: [
        { kind: 'thinking', text: 'hm', ms: 40 },
        {
          kind: 'tool',
          id: 't1',
          verb: 'read_note',
          args: { path: 'Birds.md' },
          state: 'ok',
          result: { text: 'A', images: [], error: false },
        },
        { kind: 'text', text: 'Herons stand still.' },
      ],
      replay: {
        api: 'anthropic',
        model: 'claude-opus-5-5',
        messages: [{ role: 'assistant', content: [{ type: 'thinking', signature: 's' }] }],
      },
    },
    { id: 'y2', role: 'you', at: 3, draft: { text: 'And then?', attachments: [] }, parts: [] },
  ]
  thread.usage = { input: 3_000, cached: 1_000, output: 20, reasoning: 0, window: 1_000_000 }
  return thread
}
async function carriedOut(id: string): Promise<void> {
  await vi.waitFor(() => expect(reads.filter((one) => one === `space-1/${id}`)).toHaveLength(2))
}
beforeEach(() => {
  disk.clear()
  writes.length = 0
  slowly = Promise.resolve()
})
describe('a thread kept', () => {
  test('reads back as it was written, the provider’s own record and all', async () => {
    const thread = had()
    await writeThread(thread)
    expect(await readThread('space-1', thread.id)).toEqual(thread)
    expect(await readThread('space-1', 'nobody')).toBeNull()
  })
  test('is listed newest first by its head', async () => {
    const older = { ...had(), updated: 1 }
    const newer = { ...had(), id: 'newer', title: 'Egrets', updated: 2 }
    await writeThread(older)
    await writeThread(newer)
    const heads = await listThreads('space-1')
    expect(heads.map((one) => one.title)).toEqual(['Egrets', 'Herons'])
    expect(await listThreads('space-2')).toEqual([])
  })
  test('kept with an Always the page kept before hands it to its owner once, and its file keeps no copy after (lxorb/orden-issues#2188)', async () => {
    const old = { ...had(), id: 'old-always' }
    disk.set('space-1/old-always', {
      head: null,
      body: JSON.stringify({ ...old, always: ['edit_note', 'mcp__orden__read_note', 'browser_click@shop.example'] }),
    })
    carried.length = 0
    const read = await readThread('space-1', 'old-always')
    expect(read).not.toHaveProperty('always')
    await vi.waitFor(() =>
      expect(carried).toEqual([
        { thread: 'old-always', kinds: ['edit_note', 'read_note', 'browser_click@shop.example'] },
      ]),
    )
    await vi.waitFor(() => expect(disk.get('space-1/old-always')?.body).not.toContain('"always"'))
    carried.length = 0
    await readThread('space-1', 'old-always')
    expect(carried).toEqual([])
  })
  test('read with an Always the page kept before and deleted at once, stays deleted (lxorb/orden-issues#2188)', async () => {
    disk.set('space-1/gone-always', {
      head: null,
      body: JSON.stringify({ ...had(), id: 'gone-always', always: ['edit_note'] }),
    })
    let letGo = (): void => undefined
    carrying = new Promise((resolve) => (letGo = resolve))
    reads.length = 0
    try {
      await readThread('space-1', 'gone-always')
      await deleteThread('space-1', 'gone-always')
    } finally {
      letGo()
      carrying = Promise.resolve()
    }
    await carriedOut('gone-always')
    await storedThread('space-1', 'gone-always')
    expect(disk.has('space-1/gone-always')).toBe(false)
  })
  test.each([
    [
      'written since its read',
      async (read: Thread) => {
        await writeThread({ ...read, title: 'Newer' })
        return () => Promise.resolve()
      },
    ],
    [
      'still being written in this window',
      async (read: Thread) => {
        let wrote = (): void => undefined
        slowly = new Promise((resolve) => (wrote = resolve))
        const kept = keepThread(Object.assign(read, { title: 'Newer' }))
        return async () => {
          wrote()
          await kept
        }
      },
    ],
    [
      'owed by this window after a write that failed',
      async (read: Thread) => {
        const failing = Promise.reject(new Error('the disk is full'))
        failing.catch(() => undefined)
        slowly = failing
        await keepThread(Object.assign(read, { title: 'Newer' })).catch(() => undefined)
        slowly = Promise.resolve()
        return async () => {
          await Promise.all(keepOwed())
        }
      },
    ],
  ] as const)(
    'read with an Always the page kept before and %s, keeps the newer version (lxorb/orden-issues#2188)',
    async (how, meanwhile) => {
      const id = `newer-always ${how}`
      disk.set(`space-1/${id}`, {
        head: null,
        body: JSON.stringify({ ...had(), id, always: ['edit_note'] }),
      })
      let letGo = (): void => undefined
      carrying = new Promise((resolve) => (letGo = resolve))
      reads.length = 0
      const after = await readThread('space-1', id)
        .then((read) => {
          if (!read) throw new Error('not read')
          return meanwhile(read)
        })
        .finally(() => {
          letGo()
          carrying = Promise.resolve()
        })
      await carriedOut(id)
      await after()
      expect(await storedThread('space-1', id)).toMatchObject({ title: 'Newer' })
    },
  )
  test('on an account the vault moved to a fresh id is on that id, unless written since', async () => {
    const { keepMoves } = await import('../../../ai-providers/src/api')
    await writeThread({ ...had(), id: 'before', provider: 'compatible-1', updated: 1_000 })
    await writeThread({ ...had(), id: 'after', provider: 'compatible-1', updated: 3_000 })
    keepMoves({ 'compatible-1': 'compatible-2' }, 2_000)
    expect((await readThread('space-1', 'before'))?.provider).toBe('compatible-2')
    expect((await readThread('space-1', 'after'))?.provider).toBe('compatible-1')
    const heads = await listThreads('space-1')
    expect(Object.fromEntries(heads.map((one) => [one.id, one.provider]))).toEqual({
      before: 'compatible-2',
      after: 'compatible-1',
    })
  })
  test('is gone once deleted', async () => {
    const thread = had()
    await writeThread(thread)
    await deleteThread('space-1', thread.id)
    expect(await readThread('space-1', thread.id)).toBeNull()
  })
})
describe('a file read back', () => {
  const kept = { id: 't', space: 's', provider: 'openai', model: 'gpt-5.5', turns: [] }
  test('that is not a thread is no thread', () => {
    expect(threadIn(null)).toBeNull()
    expect(threadIn({ id: 'x' })).toBeNull()
    expect(threadIn('a thread')).toBeNull()
  })
  test('written in Ask, which Approve replaced, reads as Approve', () => {
    expect(threadIn({ ...kept, mode: 'ask' })).toMatchObject({ mode: 'approve' })
  })
  test('drops an Always it kept before: the owner of a question keeps that now (lxorb/orden-issues#2188)', () => {
    expect(threadIn({ ...kept, always: ['edit_note'] })).not.toHaveProperty('always')
  })
  test('keeps the tools a task done with AI was not given, after a restart too', () => {
    const read = threadIn({ ...kept, mode: 'auto', without: ['browser_open', 7, 'write_note'] })
    expect(read?.without).toEqual(['browser_open', 'write_note'])
    expect(threadIn(kept)).not.toHaveProperty('without')
  })
  test('a question kept while it waits is read back whole, without what is not one (lxorb/orden-issues#1806)', () => {
    const questions = [
      {
        question: 'Which?',
        header: 'Colour',
        options: [{ label: 'Blue', description: '' }],
        multiple: true,
        custom: false,
      },
    ]
    const result = { text: '', images: [], error: false, approval: 'que_1', questions: [...questions, 'no', {}] }
    const part = { kind: 'tool', id: 'a', verb: 'question', args: {}, state: 'asking', result }
    const read = threadIn({ ...kept, turns: [{ id: 'm', role: 'model', at: 1, parts: [part] }] })
    expect(read?.turns[0]?.parts[0]).toMatchObject({ result: { approval: 'que_1', questions } })
  })
  test('keeps the only tools a thread may use, even none at all', () => {
    expect(threadIn({ ...kept, only: ['update_task', 3] })?.only).toEqual(['update_task'])
    expect(threadIn({ ...kept, only: [] })?.only).toEqual([])
    expect(threadIn(kept)).not.toHaveProperty('only')
  })
  test('keeps what it can read and leaves out what it cannot', () => {
    const read = threadIn({
      ...kept,
      effort: 'ludicrous',
      mode: 'yolo',
      turns: [
        {
          id: 'a',
          role: 'model',
          parts: [
            { kind: 'text', text: 'ok' },
            { kind: 'hologram' },
            { kind: 'tool', id: 'c', verb: 'read_note', state: 'running' },
          ],
        },
        { id: 'b', role: 'narrator', parts: [] },
        'nonsense',
      ],
    })
    expect(read).toMatchObject({ effort: 'auto', mode: 'approve', title: '' })
    expect(read).not.toHaveProperty('always')
    expect(read?.turns).toHaveLength(1)
    expect(read?.turns[0]?.parts).toEqual([
      { kind: 'text', text: 'ok' },
      { kind: 'tool', id: 'c', verb: 'read_note', args: {}, state: 'error' },
    ])
  })
})
describe('a thread on a send’s own mode', () => {
  test('is written and copied with its own', async () => {
    const thread = newThread('work', 'p', 'm', 'auto', 'approve')
    thread.turns = [{ id: 'y1', role: 'you', at: 1, parts: [] }]
    thread.answering = 'y1'
    Object.assign(thread, {
      own: { mode: 'approve', model: 'm', effort: 'auto' },
      mode: 'auto',
      model: 'other',
    })
    await keepThread(thread)
    const read = threadIn(JSON.parse(writes.at(-1) ?? '{}'))
    expect(read).toMatchObject({ mode: 'approve', model: 'm' })
    expect(read).not.toHaveProperty('own')
    const copy = branchThread(thread, 'y1')
    expect(copy).toMatchObject({ mode: 'approve', model: 'm' })
    expect(copy).not.toHaveProperty('own')
    expect(copy).not.toHaveProperty('answering')
  })
})
describe('a file written while its answer was on its way', () => {
  const cutOff = (parts: unknown[]) =>
    threadIn({
      ...newThread('work', 'p', 'm'),
      answering: 'm1',
      turns: [
        { id: 'y1', role: 'you', at: 1, parts: [] },
        { id: 'm1', role: 'model', at: 2, parts },
      ],
    })
  test('keeps the words, the calls and what they changed, and says the answer stopped', () => {
    const change = { path: 'Birds.md', added: 2, removed: 1 }
    const read = cutOff([
      { kind: 'text', text: 'Herons' },
      { kind: 'tool', id: 'c', verb: 'edit_note', args: {}, state: 'ok', change },
      { kind: 'tool', id: 'd', verb: 'edit_note', args: {}, state: 'running' },
    ])
    expect(read?.turns[1]?.parts).toEqual([
      { kind: 'text', text: 'Herons' },
      { kind: 'tool', id: 'c', verb: 'edit_note', args: {}, state: 'ok', change },
      { kind: 'tool', id: 'd', verb: 'edit_note', args: {}, state: 'error' },
      { kind: 'notice', code: 'stopped', text: '' },
    ])
  })
  test('asks nothing any more: what waited for the reader ended with it (lxorb/orden-issues#2026)', () => {
    const result = { text: '', images: [], error: false, approval: 'ask_1', questions: [] }
    const read = cutOff([{ kind: 'tool', id: 'c', verb: 'ask_reader', args: {}, state: 'asking', result }])
    expect(read?.turns[1]?.parts).toEqual([
      { kind: 'tool', id: 'c', verb: 'ask_reader', args: {}, state: 'error' },
      { kind: 'notice', code: 'stopped', text: '' },
    ])
  })
  test('does not say so twice, or carry the mark on', () => {
    const read = cutOff([{ kind: 'notice', code: 'error', text: 'Refused' }])
    expect(read?.turns[1]?.parts).toHaveLength(1)
    expect(read).not.toHaveProperty('answering')
  })
  test('says nothing of an answer that is not there', () => {
    const read = threadIn({
      ...newThread('work', 'p', 'm'),
      answering: 'gone',
      turns: [{ id: 'y1', role: 'you', at: 1, parts: [] }],
    })
    expect(read?.turns[0]?.parts).toEqual([])
  })
})
describe('whether anybody is answering is asked, not read off the clock', () => {
  const inFile = (thread: Thread) => {
    disk.set(`work/${thread.id}`, {
      head: {},
      body: JSON.stringify({ ...thread, answeringAt: Date.now() }),
    })
  }
  const answeringOne = () => {
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'm1', role: 'model', at: 2, parts: [{ kind: 'text', text: 'Her' }] }]
    thread.answering = 'm1'
    return thread
  }
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  test('an answer nobody holds is stopped, and the thread can be written again', async () => {
    const thread = answeringOne()
    inFile(thread)
    const read = await readThread('work', thread.id)
    expect(read?.elsewhere).toBeUndefined()
    expect(read?.turns[0]?.parts.at(-1)).toEqual({ kind: 'notice', code: 'stopped', text: '' })
    const before = writes.length
    if (read) await keepThread(read)
    expect(writes).toHaveLength(before + 1)
  })
  test('an answer whose lock nobody holds is over at once, without asking the windows', async () => {
    const thread = answeringOne()
    inFile(thread)
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        query: () => Promise.resolve({ held: [{ name: 'orden-ai-answer:another' }] }),
        request: (name: string, _how: object, given: (lock: { name: string }) => unknown) =>
          Promise.resolve(given({ name })),
      },
    })
    try {
      const read = await readThread('work', thread.id)
      expect(read?.elsewhere).toBeUndefined()
      expect(read?.turns[0]?.parts.at(-1)).toEqual({ kind: 'notice', code: 'stopped', text: '' })
    } finally {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
    }
  })
  test.each(['keeps the change', 'closes before it kept the change'])(
    'a window that is answering is left to write, and when it %s the change is in the file',
    async (how) => {
      const thread = { ...answeringOne(), pinned: 7 }
      inFile(thread)
      const free = await new Promise<() => void>((held) => {
        void navigator.locks.request(`orden-ai-answer:${thread.id}`, () => new Promise<void>((done) => held(done)))
      })
      onTestFinished(free)
      const told: Record<string, unknown>[] = []
      onTestFinished(other.hear('thread-fields', (said) => told.push(said)))
      const reading = readThread('work', thread.id)
      await elapse(2_000)
      const read = await reading
      if (!read) throw new Error('no thread')
      expect(read.elsewhere).toBe(true)
      const before = writes.length
      expect(read.pinned).toBe(7)
      delete read.pinned
      await keepThread(Object.assign(read, { title: 'Herons' }))
      await elapse(5_000)
      expect(writes).toHaveLength(before)
      expect(told.map((one) => one.what)).toEqual([{ id: thread.id, fields: { title: 'Herons', pinned: null } }])
      expect(keepOwed()).toHaveLength(1)
      if (how === 'keeps the change') {
        other.say('answered', { id: told[0]?.id, done: true })
        await elapse(5_000)
        expect(writes).toHaveLength(before)
      } else {
        free()
        await elapse(5_000)
        const kept = JSON.parse(writes.at(-1) ?? '{}') as Record<string, unknown>
        expect(kept.title).toBe('Herons')
        expect(kept).not.toHaveProperty('pinned')
      }
      expect(keepOwed()).toEqual([])
    },
  )
  test('a change another window asks for is written here and then answered', async () => {
    const thread = { ...answeringOne(), pinned: 7 }
    await keepThread(thread)
    onTestFinished(() => unclaimAnswer(thread.id))
    const kept: unknown[] = []
    const told = other
      .ask('thread-fields', { id: thread.id, fields: { title: 'Herons', pinned: null } })
      .then((done) => kept.push([done, writes.at(-1)]))
    await vi.advanceTimersByTimeAsync(100)
    await told
    expect(kept).toEqual([[true, writes.at(-1)]])
    expect(JSON.parse(writes.at(-1) ?? '{}')).toMatchObject({ title: 'Herons' })
    expect(JSON.parse(writes.at(-1) ?? '{}')).not.toHaveProperty('pinned')
  })
})
describe('a file another window is still answering in', () => {
  const held = (id: string) =>
    new Promise<() => void>((hold) => {
      void navigator.locks.request(`orden-ai-answer:${id}`, () => new Promise<void>((done) => hold(done)))
    })
  const put = (thread: Thread, text: string, mark: Record<string, unknown>) => {
    const value = { ...thread, turns: [{ id: 'm1', role: 'model', at: 2, parts: [{ kind: 'text', text }] }], ...mark }
    disk.set(`work/${thread.id}`, { head: value, body: JSON.stringify(value) })
  }
  test('says no Stopped and is not written from here, however long that window has been quiet', async () => {
    const thread = newThread('work', 'p', 'm')
    put(thread, 'Her', { answering: 'm1', answeringAt: Date.now() - 10 * 60_000 })
    onTestFinished(await held(thread.id))
    const read = await readThread('work', thread.id)
    if (!read) throw new Error('no thread')
    expect([read.elsewhere, read.turns[0]?.parts]).toEqual([true, [{ kind: 'text', text: 'Her' }]])
    const before = writes.length
    await keepThread(read)
    expect(writes).toHaveLength(before)
  })
  test('is read whole where the answer ends between the read and the question who holds it', async () => {
    const thread = newThread('work', 'p', 'm')
    put(thread, 'Her', { answering: 'm1', answeringAt: Date.now() })
    const query = vi.spyOn(navigator.locks, 'query').mockImplementationOnce(() => {
      put(thread, 'Herons', {})
      return Promise.resolve({ held: [] })
    })
    onTestFinished(() => query.mockRestore())
    expect((await readThread('work', thread.id))?.turns[0]?.parts).toEqual([{ kind: 'text', text: 'Herons' }])
  })
  test('is left alone for as long as it was written lately, where the locks list but do not work', async () => {
    const thread = newThread('work', 'p', 'm')
    put(thread, 'Her', { answering: 'm1', answeringAt: Date.now() })
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    const locks = {
      query: () => Promise.resolve({ held: [] }),
      request: () => Promise.reject(new DOMException('no', 'SecurityError')),
    }
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    onTestFinished(() => {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
    })
    expect((await readThread('work', thread.id))?.elsewhere).toBe(true)
    put(thread, 'Her', { answering: 'm1', answeringAt: Date.now() - 4 * 60_000 })
    expect((await readThread('work', thread.id))?.elsewhere).toBeUndefined()
  })
  test('is told by who holds the answer, so a tab made as a copy of that window does not cut it off', async () => {
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'm1', role: 'model', at: 2, parts: [] }]
    thread.answering = 'm1'
    await keepThread(thread)
    delete thread.answering
    const there = async () => {
      const [head] = (await listThreads('work')).filter((one) => one.id === thread.id)
      return [head?.elsewhere, (await readThread('work', thread.id))?.elsewhere, thread.turns[0]?.parts.length]
    }
    const over = await held(thread.id)
    expect(await there()).toEqual([true, true, 0])
    over()
    await navigator.locks.request(`orden-ai-answer:${thread.id}`, () => undefined)
    expect(await there()).toEqual([undefined, undefined, 1])
  })
  test('says when it was written, and only while it is answering', async () => {
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'm1', role: 'model', at: 2, parts: [] }]
    thread.answering = 'm1'
    await keepThread(thread)
    expect(typeof JSON.parse(writes.at(-1) ?? '{}').answeringAt).toBe('number')
    delete thread.answering
    await keepThread(thread)
    expect(JSON.parse(writes.at(-1) ?? '{}')).not.toHaveProperty('answeringAt')
  })
})
describe('a summary', () => {
  const compaction = { upTo: 'm1', kind: 'summary', model: 'm', summary: 'so far' }
  test('is read back from its notice, and one an older Orden kept beside the turns moves into its notice (lxorb/orden-issues#3147)', () => {
    const thread = had()
    thread.turns.splice(2, 0, toldTurn(COMPACTED))
    thread.turns.push(toldTurn(COMPACTED))
    const old = threadIn(JSON.parse(JSON.stringify({ ...thread, compaction })))!
    expect(old).not.toHaveProperty('compaction')
    expect(compactionIn(old.turns)).toEqual(compaction)
    expect(old.turns.at(-1)?.parts).toEqual([{ ...COMPACTED, compaction }])
    expect(compactionIn(threadIn(JSON.parse(JSON.stringify(old)))!.turns)).toEqual(compaction)
    expect(compactionIn(threadIn({ ...had(), compaction })!.turns)).toBeUndefined()
  })
})
describe('a branch', () => {
  test('is a copy up to a turn under a new id, with the compaction only if it is in it', () => {
    const thread = had()
    const compaction = { upTo: 'm1', kind: 'summary', model: 'm', summary: 'so far' } as const
    thread.turns.splice(2, 0, { ...toldTurn({ ...COMPACTED, compaction }), id: 'c' })
    const whole = branchThread(thread, 'y2', 'Herons again')
    expect(whole.id).not.toBe(thread.id)
    expect(whole.turns.map((one) => one.id)).toEqual(['y1', 'm1', 'c', 'y2'])
    expect(compactionIn(whole.turns)).toEqual(compaction)
    expect(whole.title).toBe('Herons again')
    const early = branchThread(thread, 'y1')
    expect(early.turns.map((one) => one.id)).toEqual(['y1'])
    expect(compactionIn(branchThread(thread, 'm1').turns)).toBeUndefined()
    early.turns.push({ id: 'z', role: 'you', at: 0, parts: [] })
    expect(thread.turns).toHaveLength(4)
  })
  test('its head is what the list draws', () => {
    expect(headOf(had())).toMatchObject({
      title: 'Herons',
      provider: 'anthropic',
      model: 'claude-opus-5-5',
    })
  })
})
describe('writing while a write is on its way', () => {
  test('is one more write, with the thread as it is by then', async () => {
    let release: () => void = () => undefined
    slowly = new Promise((go) => {
      release = go
    })
    const thread = had()
    const first = keepThread(thread)
    thread.title = 'one'
    void keepThread(thread)
    thread.title = 'two'
    const last = keepThread(thread)
    release()
    await Promise.all([first, last])
    expect(writes).toHaveLength(2)
    expect(JSON.parse(writes[1] ?? '{}')).toMatchObject({ title: 'two' })
  })
  test('has one object: what another window wrote comes into it, unless it was kept since the read began', async () => {
    const thread = { ...had(), pinned: 7 }
    await keepThread(thread)
    const { pinned, ...theirs } = { ...thread, title: 'theirs' }
    expect(pinned).toBe(7)
    await writeThread(theirs)
    expect(await storedThread('space-1', thread.id)).toBe(thread)
    expect(thread).toEqual(theirs)
    const reading = readThread('space-1', thread.id)
    await keepThread(Object.assign(thread, { title: 'mine' }))
    expect(await reading).toBe(thread)
    expect(thread.title).toBe('mine')
  })
})
describe('a helper’s thread (#1062)', () => {
  test('says whose it is, in its head too, and a file says so back', async () => {
    const thread = { ...had(), parent: 'p-1' }
    expect(headOf(thread)).toMatchObject({ parent: 'p-1' })
    await keepThread(thread)
    expect((await readThread('space-1', thread.id))?.parent).toBe('p-1')
    expect((await listThreads('space-1'))[0]).toMatchObject({ parent: 'p-1' })
    expect(threadIn({ ...thread, parent: 7 })).not.toHaveProperty('parent')
  })
  test('is in no list while its parent is, and in the list once it is gone', () => {
    const heads = [
      { ...headOf(had()), id: 'a' },
      { ...headOf(had()), id: 'b', parent: 'a' },
      { ...headOf(had()), id: 'c', parent: 'b' },
      { ...headOf(had()), id: 'd', parent: 'gone' },
    ]
    expect(chatsOf(heads).map((one) => one.id)).toEqual(['a', 'd'])
  })
  test('a branch of it is the reader’s own chat', () => {
    expect(branchThread({ ...had(), parent: 'p-1' }, 'y2')).not.toHaveProperty('parent')
  })
  test('the step that started it keeps its id through a file', () => {
    const thread = had()
    thread.turns.push({
      id: 'm2',
      role: 'model',
      at: 4,
      parts: [
        {
          kind: 'tool',
          id: 't2',
          verb: 'run_agent',
          args: {},
          state: 'ok',
          result: { text: 'done', images: [], error: false, agent: 'h-1', asks: 'Copy Gym.md' },
        },
        { kind: 'notice', code: 'command', text: '↳ check', threads: ['h-2', 4] as string[] },
      ],
    })
    const back = threadIn(JSON.parse(JSON.stringify(thread)))
    expect(back?.turns.at(-1)?.parts).toEqual([
      expect.objectContaining({ result: expect.objectContaining({ agent: 'h-1', asks: 'Copy Gym.md' }) }),
      { kind: 'notice', code: 'command', text: '↳ check', threads: ['h-2'] },
    ])
  })
  test('kept before helpers said whose they were is told its parent, not a fork', async () => {
    const parent = { ...had(), title: 'Serie 6' }
    const helper = { ...newThread('space-1', 'a', 'm'), title: '↳ Aufgabe 5' }
    const deeper = { ...newThread('space-1', 'a', 'm'), title: '↳ Aufgabe 5b' }
    const fork = { ...newThread('space-1', 'a', 'm'), title: 'Serie 6' }
    await keepThread({ ...parent, helpers: [helper.id, deeper.id, fork.id] } as Thread)
    await keepThread({ ...helper, helpers: [deeper.id] } as Thread)
    await keepThread(deeper)
    await keepThread(fork)
    expect(await findParents('space-1')).toBe(2)
    expect((await readThread('space-1', helper.id))?.parent).toBe(parent.id)
    expect((await readThread('space-1', deeper.id))?.parent).toBe(helper.id)
    expect((await readThread('space-1', fork.id))?.parent).toBeUndefined()
    expect(await findParents('space-1')).toBe(0)
  })
})
describe('a chat’s unread mark (#1064)', () => {
  test('is kept with the thread and its head, and a file says it back', async () => {
    const thread = { ...had(), answered: 20, seen: 10 }
    expect(headOf(thread)).toMatchObject({ answered: 20, seen: 10 })
    await keepThread(thread)
    expect(await readThread('space-1', thread.id)).toMatchObject({ answered: 20, seen: 10 })
    expect((await listThreads('space-1'))[0]).toMatchObject({ answered: 20, seen: 10 })
    expect(threadIn({ ...thread, answered: 'soon' })).not.toHaveProperty('answered')
  })
  test('is on a chat answered since it was seen, its helpers’ answers counted in it', () => {
    const head = (id: string, more: object) => ({ ...headOf(had()), id, ...more })
    const heads = [
      head('read', { answered: 10, seen: 20 }),
      head('new', { answered: 30, seen: 20 }),
      head('never', { answered: 5 }),
      head('quiet', {}),
      head('parent', { answered: 10, seen: 20 }),
      head('helper', { parent: 'parent', answered: 25, seen: 0 }),
      head('deeper', { parent: 'helper', answered: 15 }),
      head('orphan', { parent: 'gone', answered: 3 }),
    ]
    expect([...unreadOf(heads)].sort()).toEqual(['never', 'new', 'orphan', 'parent'])
  })
  test('is never on an archived chat, nor on it for its helpers’ answers (#2050)', () => {
    const head = (id: string, more: object) => ({ ...headOf(had()), id, ...more })
    const heads = [
      head('shelved', { answered: 30, seen: 20, archived: true }),
      head('helper', { parent: 'shelved', answered: 40 }),
      head('listed', { answered: 30, seen: 20 }),
    ]
    expect([...unreadOf(heads)]).toEqual(['listed'])
  })
})
describe('a thread two windows hold', () => {
  test('changed in one with nothing answering is told to the others, so none writes it back as it was', async () => {
    const heard: unknown[] = []
    const stop = other.hear('thread-written', (said) => heard.push(said.id))
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'y1', role: 'you', at: 1, parts: [] }]
    await keepThread(thread)
    thread.title = 'Herons'
    await keepThread(thread)
    expect(heard).toEqual([thread.id, thread.id])
    stop()
  })
  test('deleted here is told to the others', async () => {
    const heard: unknown[] = []
    const stop = other.hear('thread-deleted', (said) => heard.push([said.id, said.space]))
    const thread = newThread('work', 'p', 'm')
    await keepThread(thread)
    await deleteThread('work', thread.id)
    expect(heard).toEqual([[thread.id, 'work']])
    stop()
  })
  test('deleted in another is not written again from here, though a write was under way', async () => {
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'y1', role: 'you', at: 1, parts: [] }]
    await keepThread(thread)
    const gone: string[] = []
    const stop = otherWindowDeleted((id) => gone.push(id))
    let go: () => void = () => undefined
    slowly = new Promise<void>((resolve) => (go = resolve))
    const writingHere = keepThread(Object.assign(thread, { title: 'Herons' }))
    disk.delete(`work/${thread.id}`)
    other.say('thread-deleted', { id: thread.id, space: 'work' })
    go()
    await writingHere
    await vi.waitFor(() => expect(disk.has(`work/${thread.id}`)).toBe(false))
    const before = writes.length
    await keepThread(Object.assign(thread, { title: 'Herons again' }))
    expect(writes).toHaveLength(before)
    expect(gone).toEqual([thread.id])
    stop()
  })
})
describe('a window whose Web Locks refuse or throw', () => {
  const broken = {
    refuse: () => Promise.reject(new DOMException('no', 'SecurityError')),
    throw: () => {
      throw new DOMException('no', 'SecurityError')
    },
  }
  for (const [how, request] of Object.entries(broken)) {
    test(`still answers and still reads when they ${how}`, async () => {
      vi.useFakeTimers()
      const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: { request, query: request },
      })
      onTestFinished(() => {
        if (had) Object.defineProperty(navigator, 'locks', had)
        else Reflect.deleteProperty(navigator, 'locks')
        vi.useRealTimers()
      })
      const claimed = claimAnswer(`broken-${how}`)
      const freed = answerFreed(`broken-${how}`)
      await vi.advanceTimersByTimeAsync(10_000)
      await expect(claimed).resolves.toBe(true)
      await expect(freed).resolves.toBe(true)
      unclaimAnswer(`broken-${how}`)
    })
  }
})
describe('a window on a busy computer, whose Web Locks answer late', () => {
  const late = (held: string, slow: (name: string) => boolean) =>
    ({
      request: async (name: string, ...rest: unknown[]) => {
        const run = rest.at(-1) as (lock: Lock | null) => unknown
        if (slow(name)) await new Promise((later) => setTimeout(later, 5_000))
        return run(name === held ? null : ({ name } as Lock))
      },
      query: () => Promise.resolve({ held: [{ name: held }], pending: [] }),
    }) as unknown as LockManager
  const using = (locks: LockManager) => {
    vi.useFakeTimers()
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    onTestFinished(() => {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
      vi.useRealTimers()
    })
  }
  test('never answers a chat another window is answering', async () => {
    using(late('orden-ai-answer:busy-1', (name) => name.startsWith('orden-ai-answer:')))
    const claimed = claimAnswer('busy-1')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await claimed).toBe(false)
  })
  test('never answers it either when even its first look at the locks is late', async () => {
    using(late('orden-ai-answer:busy-2', () => true))
    const claimed = claimAnswer('busy-2')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await claimed).toBe(false)
  })
})
describe('an answer whose window got stuck', () => {
  test('is written no more from that window once another took it, and the window learns it lost', async () => {
    const held = new Map<string, string>()
    const locks = {
      request: (name: string, ...rest: unknown[]) => {
        const run = rest.at(-1) as (lock: Lock | null) => unknown
        if ((rest.length > 1 ? (rest[0] as LockOptions) : {}).ifAvailable && held.has(name))
          return Promise.resolve(run(null))
        held.set(name, 'here')
        return Promise.resolve(run({ name } as Lock)).finally(() => {
          if (held.get(name) === 'here') held.delete(name)
        })
      },
      query: () => Promise.resolve({ held: [...held].map(([name, clientId]) => ({ name, clientId })), pending: [] }),
    }
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    onTestFinished(() => {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
    })
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'y1', role: 'you', at: 1, parts: [] }]
    thread.answering = 'm1'
    const lost = vi.fn()
    expect(await claimAnswer(thread.id, lost)).toBe(true)
    onTestFinished(() => unclaimAnswer(thread.id))
    const before = writes.length
    await keepThread(thread)
    expect(writes).toHaveLength(before + 1)
    held.set(`orden-ai-answer:${thread.id}`, 'there')
    thread.title = 'Stale'
    delete thread.answering
    await keepThread(thread)
    await keepThread(thread)
    expect(writes).toHaveLength(before + 1)
    expect(lost).toHaveBeenCalledOnce()
  })
})

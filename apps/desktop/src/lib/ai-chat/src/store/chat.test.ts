import { elapse } from '../../../../../test/effects/settle'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { Draft, EngineEvent, Part, Thread, Turn } from '../../../ai-providers/src/api'

const { fakeLocks } = await import('../../../../../test/fake-locks')
const { waitFor } = vi
const { COMPACTED, compactionIn, toldTurn } = await import('../chat/transcript')
interface Line {
  name: string
  onmessage: ((event: { data: unknown }) => void) | null
  said: Record<string, unknown>[]
}
const lines = vi.hoisted(() => [] as Line[])
vi.stubGlobal(
  'BroadcastChannel',
  class {
    onmessage = null
    said: Record<string, unknown>[] = []
    constructor(readonly name: string) {
      lines.push(this)
    }
    postMessage = (message: Record<string, unknown>) => void this.said.push(message)
    addEventListener = () => undefined
    close = () => undefined
  },
)
const windowsLine = () => [...lines].reverse().find((one) => one.name === 'orden:windows')
const fromWindowB = (kind: string, what: Record<string, unknown>) =>
  windowsLine()?.onmessage?.({ data: { ...what, kind, from: 'window-b' } })
const toldOthers = (kind: string) => (windowsLine()?.said ?? []).filter((one) => one.kind === kind)
const reads = vi.hoisted(() => ({ count: 0, limit: Infinity }))
const readIds = vi.hoisted(() => [] as string[])
const kept = vi.hoisted(() => new Map<string, Map<string, { head: unknown; body: string }>>())
const stoppedCalls = vi.hoisted(() => [] as string[])
const goneCalls = vi.hoisted(() => [] as string[])
const deleted = vi.hoisted(() => [] as string[])
const refusing = vi.hoisted(() => ({ delete: false, write: false, after: null as Promise<void> | null }))
const slow = vi.hoisted(() => ({
  write: null as Promise<void> | null,
  read: null as Promise<void> | null,
  list: null as Promise<void> | null,
}))
const disk = vi.hoisted(() => ({ busy: new Set<Promise<unknown>>(), held: new Set<Promise<unknown>>() }))
const counted = vi.hoisted(() => <T>(answer: Promise<T>, held: boolean): Promise<T> => {
  const calls = held ? disk.held : disk.busy
  calls.add(answer)
  const done = () => void calls.delete(answer)
  answer.then(done, done)
  return answer
})
vi.mock('../../../platform/src/tauri', () => ({
  isNative: true,
  invoke: (command: string, args: Record<string, unknown>) => {
    if (command === 'agents_stop') stoppedCalls.push(String(args.thread))
    if (command === 'agents_stop' && args.gone === true) goneCalls.push(String(args.thread))
    const space = String(args.space)
    const shelf = kept.get(space) ?? new Map<string, { head: unknown; body: string }>()
    kept.set(space, shelf)
    if (command === 'ai_threads_list') {
      const heads = [...shelf.values()].map((one) => one.head)
      return counted(
        (slow.list ?? Promise.resolve()).then(() => heads),
        !!slow.list,
      )
    }
    if (command === 'ai_thread_read') {
      reads.count += 1
      readIds.push(String(args.id))
      if (reads.count > reads.limit) return new Promise(() => undefined)
      const body = shelf.get(String(args.id))?.body ?? null
      return counted(
        (slow.read ?? Promise.resolve()).then(() => body),
        !!slow.read,
      )
    }
    if (command === 'ai_thread_write') {
      if (refusing.write) return counted(Promise.reject(new Error('the disk is full')), false)
      const body = String(args.body)
      const write = () => void shelf.set(String(args.id), { head: JSON.parse(body), body })
      if (slow.write) return counted(slow.write.then(write), true)
      write()
      return counted(Promise.resolve(null), false)
    }
    if (command === 'ai_thread_delete') {
      if (refusing.delete) {
        refusing.delete = false
        const after = refusing.after
        return counted(
          (after ?? Promise.resolve()).then(() => Promise.reject(new Error('locked'))),
          !!after,
        )
      }
      shelf.delete(String(args.id))
      deleted.push(`${space}/${String(args.id)}`)
      return counted(Promise.resolve(null), false)
    }
    return counted(Promise.resolve(null), false)
  },
}))
const place = vi.hoisted(() => ({
  spaces: [
    { id: 'work', name: 'Work', root: '/notes/Work' },
    { id: 'home', name: 'Home', root: '/notes/Home' },
  ],
  activeSpaceId: 'work',
  notes: [],
  leftOutOf: () => [],
  noteText: () => Promise.resolve(null),
  noteFrom: vi.fn((_text: string, folder?: string) =>
    Promise.resolve<string | null>(folder ? `${folder}/Answer.md` : null),
  ),
  open: vi.fn(() => Promise.resolve()),
}))
vi.mock('../../../workspace/src/api', () => ({ workspace: place, agentMarks: { open: null } }))
vi.mock('../commands/found', () => ({
  fromOthers: () => Promise.resolve(false),
  fromOthersIn: () => Promise.resolve(false),
}))
vi.mock('../../../ai-providers/src/store.svelte', () => {
  const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' }
  return { ai: { providerFor: () => provider, provider: () => provider } }
})
const until = vi.hoisted(() => Date.now() + 3_600_000)
const limited = vi.hoisted(() => (thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
  const notice = { kind: 'notice', code: 'error', text: 'At its limit' } as const
  thread.turns.push({ id: crypto.randomUUID(), role: 'you', at: 1, parts: [], draft })
  thread.turns.push({ id: crypto.randomUUID(), role: 'model', at: 1, parts: [notice] })
  on({ type: 'limit', limit: { state: 'reached', until, untilWords: null } })
  on({ type: 'done', stop: 'error', error: notice.text })
  return Promise.resolve()
})
const listedNone = vi.hoisted(() => () => Promise.resolve([]))
const engine = vi.hoisted(() => ({
  models: listedNone,
  send: vi.fn(limited),
  steer: vi.fn((_thread: Thread, _text: string) => Promise.resolve(false)),
  release: vi.fn((_thread: Thread) => undefined),
}))
vi.mock('./setup', () => ({ engineOf: () => Promise.resolve(engine) }))
const edits = vi.hoisted(() => [] as string[])
vi.mock('../review/index', () => ({
  editMessage: (_thread: unknown, turn: string, text: string, panel: { send(text: string): void }) => {
    edits.push(`${turn}:${text}`)
    panel.send(text)
    return Promise.resolve()
  },
  openRewind: (...args: unknown[]) => void rewinds.push(args),
}))
const rewinds = vi.hoisted(() => [] as unknown[])
const gathering = vi.hoisted(() => ({ gate: Promise.resolve(), asked: 0 }))
vi.mock('./gather', async (importOriginal) => {
  const real = await importOriginal<typeof import('./gather')>()
  return {
    ...real,
    draftOf: async (...args: Parameters<typeof real.draftOf>) => {
      gathering.asked += 1
      await gathering.gate
      return real.draftOf(...args)
    },
  }
})
const ticking = vi.hoisted(() => ({
  answer: null as { id: string; ticked: boolean } | null,
  asked: [] as string[],
}))
const asksName = vi.hoisted(() => vi.fn<() => Promise<string | null>>())
vi.mock('../../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    ask: asksName,
    confirm: () => Promise.resolve(true),
    chooseTicking: (_: unknown, options: { title: string }) => {
      ticking.asked.push(options.title)
      return Promise.resolve(ticking.answer)
    },
  },
}))
async function launched() {
  vi.resetModules()
  const { chat } = await import('./chat.svelte')
  return chat
}
function settled(): Promise<void> {
  return waitFor(async () => {
    await vi.dynamicImportSettled()
    expect(disk.busy.size).toBe(0)
  })
}
const tasksHere = async () => (await import('../commands/tasks.svelte')).tasks
async function opened(spaces = ['work'], here = 'work') {
  const chat = await launched()
  chat.here(here)
  chat.know(spaces)
  return chat
}
beforeEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  kept.clear()
  deleted.length = 0
  localStorage.clear()
  engine.send.mockReset()
  engine.send.mockImplementation(limited)
  engine.steer = vi.fn((_thread: Thread, _text: string) => Promise.resolve(false))
  engine.models = listedNone
  Object.assign(refusing, { delete: false, write: false, after: null })
  Object.assign(slow, { write: null, read: null, list: null })
  Object.assign(disk, { busy: new Set(), held: new Set() })
  Object.assign(gathering, { gate: Promise.resolve(), asked: 0 })
  ticking.answer = null
  ticking.asked.length = 0
  place.activeSpaceId = 'work'
  place.noteFrom.mockClear()
  place.open.mockClear()
  stoppedCalls.length = 0
  edits.length = 0
  rewinds.length = 0
})
afterEach(() => waitFor(() => expect(disk.busy.size).toBe(0)))
async function asked(spaces = ['work'], provider = 'p', more: Turn[] = []) {
  const { keepThread, newThread } = await import('../chat/threads')
  const thread = newThread('work', provider, 'm')
  thread.title = 'Plan'
  const draft = { text: 'old question', attachments: [] }
  thread.turns = [{ id: 'u1', role: 'you', at: 1, parts: [], draft }, ...more]
  await keepThread(thread)
  const chat = await opened(spaces)
  await chat.openThread(thread.id, false)
  return chat
}
async function heldBy(chat: Awaited<ReturnType<typeof launched>>, id: string): Promise<Thread> {
  await chat.openThread(id, false)
  return chat.thread!
}
async function takenElsewhere(id: string) {
  const { turns } = await import('../chat/turns.svelte')
  turns.step(id, { type: 'taken' })
}
function answerTurns(thread: Thread, draft: Draft, on: (event: EngineEvent) => void) {
  const turn: Turn = { id: crypto.randomUUID(), role: 'you', at: 1, parts: [], draft }
  thread.turns.push(turn)
  on({ type: 'turn', turn })
  thread.turns.push({ id: crypto.randomUUID(), role: 'model', at: 1, parts: [] })
}
function onDisk(id: string): Thread | null {
  const body = kept.get('work')?.get(id)?.body
  return body ? (JSON.parse(body) as Thread) : null
}
async function had(space: string, title: string, updated: number) {
  const { keepThread, newThread } = await import('../chat/threads')
  const thread = newThread(space, 'p', 'm')
  thread.title = title
  thread.turns = [{ id: `${title}-1`, role: 'you', at: updated, parts: [] }]
  thread.updated = updated
  await keepThread(thread)
  return thread
}
const CLOCK = ['setTimeout', 'clearTimeout', 'Date'] as const
const restarted = () => {
  vi.resetModules()
  return import('../chat/threads')
}
describe('the panel’s chats', () => {
  test('are one list of every space’s, newest first, each still kept where it was asked', async () => {
    await had('work', 'Quarterly plan', 1_000)
    await had('home', 'Garden', 3_000)
    await had('home', 'Recipes', 2_000)
    localStorage.setItem('orden:ai-sidebar', JSON.stringify({ open: { home: 'none-left' } }))
    const chat = await opened(['work', 'home'])
    await waitFor(() => expect(chat.heads).toHaveLength(3))
    expect(chat.heads.map((one) => [one.title, one.space])).toEqual([
      ['Garden', 'home'],
      ['Recipes', 'home'],
      ['Quarterly plan', 'work'],
    ])
  })
  test('move a chat open on an account the vault moved to a fresh id along with it', async () => {
    const plan = await had('work', 'Quarterly plan', 1_000)
    const chat = await opened()
    await chat.openThread(plan.id, false)
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    chat.known.by = { p: [] }
    const { keepMoves } = await import('../../../ai-providers/src/api')
    keepMoves({ p: 'p-2' })
    expect(chat.thread?.provider).toBe('p-2')
    expect(chat.head?.provider).toBe('p-2')
    expect(chat.heads.map((one) => one.provider)).toEqual(['p-2'])
    expect(chat.models).toEqual({ 'p-2': [] })
  })
  test('drop a model list asked before the vault moved its account off that id', async () => {
    const chat = await launched()
    chat.know(['work'])
    let answer: (list: never[]) => void = () => undefined
    const asked = vi.spyOn(engine, 'models').mockReturnValueOnce(new Promise((done) => (answer = done)))
    const listing = chat.loadModels({ id: 'p', kind: 'compatible', model: 'm', name: 'Fake' })
    await waitFor(() => expect(asked).toHaveBeenCalled())
    const { keepMoves } = await import('../../../ai-providers/src/api')
    keepMoves({ p: 'p-3' })
    answer([{ id: 'theirs', name: 'Theirs' } as never])
    await listing
    asked.mockRestore()
    expect(chat.models.p).toBeUndefined()
  })
  test('let go of a chat read once another is open, so a long session holds only what it shows', async () => {
    const names = Array.from({ length: 12 }, (_, at) => `Chat ${String(at)}`)
    const made = []
    for (const [at, name] of names.entries()) made.push(await had('work', name, 1_000 + at))
    const chat = await opened()
    for (const one of made) await chat.openThread(one.id, false)
    const readsOf = (id = '') => readIds.filter((one) => one === id).length
    const reopened = async (id = '') => {
      const was = readsOf(id)
      await chat.openThread(id, false)
      return readsOf(id) > was
    }
    expect(await reopened(made.at(-1)?.id)).toBe(false)
    for (const one of made.slice(0, -1)) expect(await reopened(one.id)).toBe(true)
    expect(await reopened(made.at(-1)?.id)).toBe(true)
    await chat.openThread(made[0]?.id ?? '', false)
    expect(chat.thread?.title).toBe('Chat 0')
  })
  test('show the one picked last, however long an earlier one takes to read', async () => {
    const [plan, garden] = [await had('work', 'Quarterly plan', 5_000), await had('work', 'Garden', 4_000)]
    const chat = await opened()
    chat.newThread()
    let read: () => void = () => undefined
    slow.read = new Promise((resolve) => (read = resolve))
    const first = chat.openThread(plan.id, false)
    slow.read = null
    await chat.openThread(garden.id, false)
    read()
    await first
    expect(chat.thread?.id).toBe(garden.id)
    const again = chat.openThread(plan.id, false)
    chat.send('Water them')
    await again
    expect(chat.thread?.id).toBe(garden.id)
  })
  test('stay as they are when the space changes: the open one, its draft, its space', async () => {
    const plan = await had('work', 'Quarterly plan', 5_000)
    await had('home', 'Garden', 4_000)
    const chat = await opened(['work', 'home'])
    await chat.openThread(plan.id, false)
    chat.text = 'and the budget for'
    chat.here('home')
    chat.know(['work', 'home'])
    expect(chat.head?.id).toBe(plan.id)
    expect(chat.text).toBe('and the budget for')
    expect(chat.thread?.space).toBe('work')
    await waitFor(() => expect(chat.heads.map((one) => one.title)).toEqual(['Quarterly plan', 'Garden']))
    expect(chat.head?.id).toBe(plan.id)
  })
  test('start a new one in the space in front, and an empty one follows the reader', async () => {
    const chat = await opened(['work', 'home'])
    chat.newThread()
    expect(chat.thread?.space).toBe('work')
    chat.here('home')
    expect(chat.thread?.space).toBe('home')
  })
  test('tell whoever draws them the folder of the space the chat asks about', async () => {
    const plan = await had('work', 'Quarterly plan', 5_000)
    const chat = await opened(['work', 'home'])
    const { computed } = await import('../../../../../test/effects/runes.svelte')
    const root = computed(() => chat.root)
    expect(root()).toBe('/notes/Work')
    chat.here('home')
    expect(root()).toBe('/notes/Home')
    await chat.openThread(plan.id, false)
    expect(root()).toBe('/notes/Work')
  })
  test('start a new one on the model last picked, the next time too', async () => {
    const chat = await opened(['work', 'home'])
    await chat.chooseModel('p', 'picked')
    const next = await opened(['work', 'home'])
    expect(next.head?.model).toBe('picked')
  })
  test('open the one open last, whichever space it is in', async () => {
    const garden = await had('home', 'Garden', 1_000)
    await had('work', 'Quarterly plan', 9_000)
    localStorage.setItem('orden:ai-sidebar', JSON.stringify({ last: garden.id }))
    const fresh = await opened(['work', 'home'])
    await waitFor(() => expect(fresh.head?.id).toBe(garden.id))
  })
  test('open a new one where a new one was open when the panel was left', async () => {
    const garden = await had('home', 'Garden', 1_000)
    const chat = await opened(['work', 'home'])
    await chat.openThread(garden.id, false)
    chat.newThread()
    const next = await opened(['work', 'home'])
    await waitFor(() => expect(next.heads).toHaveLength(1))
    expect(next.head?.kept).toBe(false)
  })
  test('delete a thread from the space it is kept in', async () => {
    const garden = await had('home', 'Garden', 1_000)
    const chat = await opened(['work', 'home', 'more'])
    await waitFor(() => expect(chat.heads.some((one) => one.id === garden.id)).toBe(true))
    await chat.remove(garden.id)
    expect(deleted).toEqual([`home/${garden.id}`])
    expect(chat.heads.some((one) => one.id === garden.id)).toBe(false)
  })
  test('read and delete a chat made after the list was read from its own space, not from the one in front', async () => {
    const chat = await opened(['work', 'home'])
    const late = await had('home', 'Made elsewhere', 1_000)
    await chat.openThread(late.id)
    expect(chat.thread?.title).toBe('Made elsewhere')
    const later = await had('home', 'Made elsewhere too', 2_000)
    await chat.remove(later.id)
    expect(deleted).toEqual([`home/${later.id}`])
  })
  test('take a task done with AI as one more, sent in its mode while the open one stays', async () => {
    const chat = await opened(['work', 'home'])
    const open = chat.thread
    void chat.startAside('home', 'Book the dentist', 'auto', 'Do this task')
    const task = chat.threadOf(chat.running[0] ?? '')
    expect([task?.space, task?.title, task?.mode]).toEqual(['home', 'Book the dentist', 'auto'])
    expect(chat.pending[task?.id ?? '']?.text).toBe('Do this task')
    expect(chat.thread).toBe(open)
    await waitFor(() => expect(chat.heads.map((one) => one.title)).toEqual(['Book the dentist']))
  })
  test('say which space a running thread works in, for its calls that name none', async () => {
    const chat = await opened(['work', 'home'])
    const { callerOf, threadSpaceOf } = await import('../../../automation/src/api')
    const aside = chat.startAside('home', 'Book the dentist', 'auto', 'Do this task')
    const task = chat.running[0] ?? ''
    const agent = { id: 'orden-anthropic', name: 'Claude', built_in: true }
    expect(threadSpaceOf(callerOf(agent, task))).toBe('home')
    expect(threadSpaceOf(callerOf(agent, 'nobody'))).toBeNull()
    expect(threadSpaceOf(callerOf(agent))).toBeNull()
    await aside
  })
  test('at the plan’s limit, send the message again once it resets, in another chat too', async () => {
    engine.send.mockClear()
    const chat = await opened()
    chat.text = 'go on'
    chat.submit({ front: null, selection: '' })
    const asked = chat.thread
    await waitFor(() => expect(chat.resets[String(asked?.id)]).toEqual({ until, waiting: false }))
    vi.useFakeTimers({ now: until - 3_600_000, toFake: [...CLOCK] })
    chat.waitForReset(true)
    chat.newThread()
    await vi.advanceTimersByTimeAsync(until - Date.now())
    expect(engine.send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    vi.useRealTimers()
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
    const [again, draft] = engine.send.mock.calls[1] ?? []
    expect(again?.id).toBe(asked?.id)
    expect(draft).toMatchObject({ text: 'go on', attachments: [] })
  })
  test('send it once at the reset, though the machine slept until after it or the reset is a month away', async () => {
    engine.send.mockClear()
    const chat = await opened()
    chat.text = 'go on'
    chat.submit({ front: null, selection: '' })
    await waitFor(() => expect(chat.resets[String(chat.thread?.id)]).toEqual({ until, waiting: false }))
    vi.useFakeTimers({ now: until - 30 * 86_400_000, toFake: [...CLOCK] })
    chat.waitForReset(true)
    await elapse(3_600_000)
    expect(engine.send).toHaveBeenCalledTimes(1)
    vi.setSystemTime(until + 3_600_000)
    await elapse(60_000)
    vi.useRealTimers()
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
  })
  test('waits on for the plan to reset while another window writes in the chat for a moment', async () => {
    const chat = await opened()
    chat.text = 'go on'
    chat.submit({ front: null, selection: '' })
    const id = String(chat.thread?.id)
    await waitFor(() => expect(chat.resets[id]?.waiting).toBe(false))
    chat.waitForReset(true)
    await settled()
    let free: () => void = () => undefined
    const held = new Promise<void>((go) => (free = go))
    const other = navigator.locks.request(`orden-ai-answer:${id}`, () => held)
    await chat.saw(id)
    const during = chat.resets[id]?.waiting
    free()
    await other
    await waitFor(() => expect(onDisk(id)?.seen).toBe(chat.thread?.seen))
    expect([during, chat.resets[id]?.waiting]).toEqual([true, true])
  })
  test('wait no longer for the plan to reset once the wait is taken back', async () => {
    const chat = await opened()
    engine.send.mockClear()
    chat.text = 'go on'
    chat.submit({ front: null, selection: '' })
    await waitFor(() => expect(chat.resets[String(chat.thread?.id)]?.waiting).toBe(false))
    vi.useFakeTimers({ now: until - 3_600_000, toFake: [...CLOCK] })
    chat.waitForReset(true)
    chat.waitForReset(false)
    await vi.advanceTimersByTimeAsync(7_200_000)
    vi.useRealTimers()
    expect(engine.send).toHaveBeenCalledTimes(1)
  })
})
describe('the field while a message is changed', () => {
  const note = { kind: 'note', path: '/notes/Work/Plan.md', name: 'Plan' } as never
  test('leaves the draft alone while an earlier message is edited in place, and on Escape', async () => {
    const chat = await asked()
    chat.text = 'a long new draft'
    chat.chips = [note]
    chat.startEdit('u1')
    expect([chat.editing?.id, chat.text, chat.chips]).toEqual(['u1', 'a long new draft', [note]])
    chat.saidEdit.end(chat.head!.id)
    expect([chat.editing, chat.text, chat.chips]).toEqual([null, 'a long new draft', [note]])
  })
  test('sends the message edited in place as the earlier one changed, and leaves the draft alone', async () => {
    const chat = await asked()
    edits.length = 0
    chat.text = 'a long new draft'
    chat.startEdit('u1')
    chat.resend('  old question, fixed ')
    expect(chat.editing).toBeNull()
    expect(edits).toEqual(['u1:old question, fixed'])
    expect(chat.text).toBe('a long new draft')
  })
  test('sends nothing for a message edited in place down to nothing', async () => {
    const chat = await asked()
    edits.length = 0
    chat.startEdit('u1')
    chat.resend('   ')
    expect([chat.editing?.id, edits]).toEqual(['u1', []])
  })
  test('edits one message in place at a time', async () => {
    const chat = await asked(['work'], 'p', [
      { id: 'u2', role: 'you', at: 2, parts: [], draft: { text: 'later', attachments: [] } },
    ])
    chat.startEdit('u1')
    chat.startEdit('u2')
    expect(chat.editing?.id).toBe('u2')
  })
  async function queueOf(chat: Awaited<ReturnType<typeof asked>>) {
    await queuedBehind(chat)
    for (const words of ['third', 'fourth']) chat.send(words)
    return chat.queue[1]!.id
  }
  test('changes a queued message where it stands and leaves the draft alone (lxorb/orden-issues#1818)', async () => {
    const chat = await asked()
    const id = await queueOf(chat)
    chat.text = 'a long new draft'
    chat.chips = [note]
    chat.holdQueued(id)
    expect(chat.holding?.id).toBe(id)
    chat.changeQueued(id, '  third, changed ')
    expect([chat.holding, chat.text, chat.chips]).toEqual([null, 'a long new draft', [note]])
    expect(chat.queue.map((one) => one.text)).toEqual(['second', 'third, changed', 'fourth'])
  })
  test('takes a queued message changed down to nothing out of the queue', async () => {
    const chat = await asked()
    const id = await queueOf(chat)
    chat.holdQueued(id)
    chat.changeQueued(id, '   ')
    expect(chat.holding).toBeNull()
    expect(chat.queue.map((one) => one.text)).toEqual(['second', 'fourth'])
  })
  test('holds one queued message at a time, and none that is not queued', async () => {
    const chat = await asked()
    const id = await queueOf(chat)
    chat.holdQueued(chat.queue[0]!.id)
    chat.holdQueued(id)
    expect(chat.holding?.id).toBe(id)
    chat.letQueuedGo()
    chat.holdQueued('gone')
    expect(chat.holding).toBeNull()
    expect(chat.queue.map((one) => one.text)).toEqual(['second', 'third', 'fourth'])
  })
  test('keeps an edited message that could not be sent, with the draft it gave back', async () => {
    const chat = await asked()
    engine.send.mockImplementationOnce(() => Promise.reject(new Error('down')))
    chat.text = 'a long new draft'
    chat.startEdit('u1')
    chat.resend('old question, fixed')
    await waitFor(() => expect(chat.trouble).toBe('down'))
    expect(chat.text).toBe('old question, fixed\n\na long new draft')
  })
  test('keeps a queued message that could not be sent, whatever the field holds by then', async () => {
    const chat = await asked()
    let answer: () => void = () => undefined
    engine.send.mockImplementationOnce((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      answerTurns(thread, draft, on)
      return new Promise<void>((resolve) => (answer = resolve))
    })
    engine.send.mockImplementationOnce(() => Promise.reject(new Error('down')))
    const around = { front: null, selection: '' }
    chat.text = 'first'
    engine.send.mockClear()
    chat.submit(around)
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    const words = { kind: 'words', id: 'w', label: 'w', text: 'Herons stand' } as const
    chat.text = 'second'
    chat.chips = [words]
    chat.submit(around)
    chat.text = 'typed since'
    answer()
    await waitFor(() => expect(chat.trouble).toBe('down'))
    expect([chat.text, chat.chips]).toEqual(['second\n\ntyped since', [words]])
  })
  test('keeps a message that could not be sent in the queue of its chat, once another chat is in front', async () => {
    const chat = await asked()
    const thread = chat.thread!
    let refuse: (error: Error) => void = () => undefined
    engine.send.mockImplementationOnce(() => new Promise<void>((_, reject) => (refuse = reject)))
    engine.send.mockClear()
    chat.text = 'and egrets?'
    chat.submit({ front: null, selection: '' })
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    chat.newThread()
    refuse(new Error('down'))
    await waitFor(() => expect(chat.running).toEqual([]))
    await settled()
    expect([chat.text, chat.trouble]).toEqual(['', null])
    await chat.openThread(thread.id, false)
    expect(chat.queue.map((one) => one.text)).toEqual(['and egrets?'])
    expect(engine.send).toHaveBeenCalledTimes(1)
  })
  let hearing: ((event: EngineEvent) => void) | null = null
  async function queuedBehind(chat: Awaited<ReturnType<typeof asked>>) {
    let answer: () => void = () => undefined
    engine.send.mockImplementationOnce(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void, signal?: AbortSignal) => {
        answerTurns(thread, draft, on)
        return new Promise<void>((resolve) => {
          hearing = on
          answer = resolve
          signal?.addEventListener('abort', () => resolve())
        })
      },
    )
    engine.send.mockClear()
    chat.text = 'first'
    chat.submit(around)
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    chat.text = 'second'
    chat.submit(around)
    return () => answer()
  }
  const around = { front: null, selection: '' }
  const sentWords = () => (engine.send.mock.calls as unknown as [unknown, Draft][]).map((call) => call[1].text)
  test('waits for a queued message held for an edit when the answer ends, and sends it once let go (lxorb/orden-issues#1818)', async () => {
    const chat = await asked()
    const answer = await queuedBehind(chat)
    chat.holdQueued(chat.queue[0]!.id)
    answer()
    await waitFor(() => expect(chat.busy).toBe(false))
    await settled()
    expect(sentWords()).toEqual(['first'])
    chat.letQueuedGo()
    await waitFor(() => expect(sentWords()).toEqual(['first', 'second']))
    expect(chat.queue).toEqual([])
  })
  test('sends a queued message saved after the answer ended, as changed', async () => {
    const chat = await asked()
    const answer = await queuedBehind(chat)
    const id = chat.queue[0]!.id
    chat.holdQueued(id)
    answer()
    await waitFor(() => expect(chat.busy).toBe(false))
    chat.changeQueued(id, 'second, changed')
    await waitFor(() => expect(sentWords()).toEqual(['first', 'second, changed']))
  })
  test('keeps what is being changed with its chat while another one is in front, and sends none of it (lxorb/orden-issues#2854)', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    const answer = await queuedBehind(chat)
    const second = chat.queue[0]!.id
    chat.holdQueued(second)
    chat.holdQueued(second, 'second, chan')
    answer()
    await waitFor(() => expect(chat.busy).toBe(false))
    chat.startEdit('u1')
    chat.saidEdit.type(chat.head!.id, 'old question, chan')
    chat.newThread()
    expect([chat.editing, chat.holding]).toEqual([null, null])
    await settled()
    expect(sentWords()).toEqual(['first'])
    await chat.openThread(id)
    expect(chat.editing).toEqual({ id: 'u1', text: 'old question, chan' })
    expect(chat.holding).toEqual({ id: second, text: 'second, chan' })
    chat.changeQueued(second, 'second, changed')
    await waitFor(() => expect(sentWords()).toEqual(['first', 'second, changed']))
  })
  test('keeps a queued message let go after a stop waiting in the queue', async () => {
    const chat = await asked()
    await queuedBehind(chat)
    chat.holdQueued(chat.queue[0]!.id)
    chat.stop()
    await waitFor(() => expect(chat.busy).toBe(false))
    chat.letQueuedGo()
    await settled()
    expect(sentWords()).toEqual(['first'])
    expect(chat.queue.map((one) => one.text)).toEqual(['second'])
  })
  test('lets a held queued message go when it is steered into the running answer', async () => {
    const chat = await asked()
    const steer = vi.fn((thread: Thread, text: string) => {
      const turn = {
        id: crypto.randomUUID(),
        role: 'you' as const,
        at: 1,
        parts: [],
        steered: true,
        draft: { text, attachments: [] },
      }
      thread.turns.push(turn)
      hearing?.({ type: 'turn', turn })
      return Promise.resolve(true)
    })
    ;(engine as unknown as { steer: unknown }).steer = steer
    const answer = await queuedBehind(chat)
    const id = chat.queue[0]!.id
    chat.holdQueued(id)
    chat.steerQueued(id)
    expect(chat.holding).toBeNull()
    answer()
    await waitFor(() => expect(chat.busy).toBe(false))
    expect(steer).toHaveBeenCalledWith(expect.anything(), 'second')
    expect(sentWords()).toEqual(['first'])
  })
  test('keeps a queued message whole when its note cannot go into the running answer', async () => {
    const chat = await asked()
    const answer = await queuedBehind(chat)
    chat.chips = [{ kind: 'words', id: 'Herons', label: 'Herons', text: 'Herons fish.' }]
    chat.text = 'with a note'
    chat.submit(around)
    chat.steerQueued(chat.queue[1]!.id)
    expect(chat.queue[1]).toMatchObject({ text: 'with a note', chips: [{ id: 'Herons' }] })
    expect(engine.steer).not.toHaveBeenCalled()
    answer()
  })
  test('lists a chat by the name typed while its answer ended behind another chat', async () => {
    const chat = await asked()
    const id = chat.thread!.id
    const answer = await queuedBehind(chat)
    chat.unqueue(chat.queue[0]!.id)
    let named: (name: string) => void = () => undefined
    asksName.mockReturnValueOnce(new Promise((resolve) => (named = resolve)))
    const renamed = chat.rename(undefined, id)
    chat.newThread()
    answer()
    await waitFor(() => expect(chat.threadOf(id)).toBeNull())
    named('Herons')
    await renamed
    expect(chat.heads.find((one) => one.id === id)?.title).toBe('Herons')
  })
  async function heldAfterAnswer(chat: Awaited<ReturnType<typeof asked>>) {
    const answer = await queuedBehind(chat)
    chat.text = 'my draft'
    chat.holdQueued(chat.queue[0]!.id)
    answer()
    await waitFor(() => expect(chat.busy).toBe(false))
  }
  test('neither sends nor keeps again a deleted chat’s queued message being changed', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    await heldAfterAnswer(chat)
    await chat.remove(id)
    await settled()
    expect(sentWords()).toEqual(['first'])
    expect(kept.get('work')?.has(id)).toBe(false)
  })
  test('does not send an archived chat’s queued message being changed', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    await heldAfterAnswer(chat)
    void chat.archive(id)
    await waitFor(() => expect(chat.thread?.id).not.toBe(id))
    await settled()
    expect(sentWords()).toEqual(['first'])
  })
  test('opens an earlier message to edit in place while a queued one is held, and sends the queued one after', async () => {
    const chat = await asked()
    await heldAfterAnswer(chat)
    chat.startEdit('u1')
    expect([chat.editing?.id, chat.holding?.id, chat.text]).toEqual(['u1', chat.queue[0]!.id, 'my draft'])
    chat.saidEdit.end(chat.head!.id)
    await settled()
    expect(sentWords()).toEqual(['first'])
    chat.letQueuedGo()
    await waitFor(() => expect(sentWords()).toEqual(['first', 'second']))
  })
  test('sends what was queued while Ask again answered', async () => {
    const chat = await asked()
    let answer: () => void = () => undefined
    engine.send.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)))
    engine.send.mockClear()
    const thread = chat.thread!
    const compaction = {
      upTo: thread.turns.at(-1)!.id,
      kind: 'summary',
      model: 'm',
      summary: 'since taken back',
    } as const
    thread.turns.push(toldTurn({ ...COMPACTED, compaction }))
    chat.retry()
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    expect(compactionIn(thread.turns)).toBeUndefined()
    chat.text = 'second'
    chat.submit(around)
    chat.text = 'third'
    chat.submit(around)
    chat.holdQueued(chat.queue[1]!.id)
    answer()
    await waitFor(() => expect(sentWords()).toEqual(['old question', 'second']))
    await settled()
    expect(sentWords()).toEqual(['old question', 'second'])
    chat.letQueuedGo()
    await waitFor(() => expect(sentWords()).toEqual(['old question', 'second', 'third']))
  })
  test('sends what was queued while the chat was compacted, after the summary it now goes on from', async () => {
    const chat = await asked()
    const last = chat.thread?.turns.at(-1)?.id
    let done: () => void = () => undefined
    const made = { kind: 'summary', model: 'm', summary: 'Herons wait.' }
    const compact = vi.fn(() => new Promise((resolve) => (done = () => resolve(made))))
    ;(engine as unknown as { compact: unknown }).compact = compact
    engine.send.mockClear()
    chat.compact()
    await waitFor(() => expect(compact).toHaveBeenCalled())
    chat.text = 'second'
    chat.submit(around)
    expect(sentWords()).toEqual([])
    done()
    await waitFor(() => expect(sentWords()).toEqual(['second']))
    expect(chat.thread?.turns.flatMap((one) => one.parts)).toContainEqual({
      ...COMPACTED,
      compaction: { ...made, upTo: last },
    })
  })
  test('a chat rewound to before its first message is kept as that, and is no new chat', async () => {
    const chat = await asked()
    const thread = chat.thread!
    await chat.alone(thread, () => {
      thread.turns.splice(0)
      return Promise.resolve('end')
    })
    await settled()
    expect(JSON.parse(kept.get('work')?.get(thread.id)?.body ?? '')).toMatchObject({ turns: [] })
    expect(chat.head?.kept).toBe(true)
    chat.newThread()
    expect(chat.thread?.id).not.toBe(thread.id)
  })
  test('a message sent while the chat is rewound is asked after it, and the field of another chat is left alone', async () => {
    const chat = await asked()
    const thread = chat.thread!
    engine.send.mockClear()
    let done: () => void = () => undefined
    const rewinding = chat.alone(thread, async () => {
      await new Promise<void>((resolve) => (done = resolve))
      thread.turns.splice(0)
      chat.fill(thread, 'first')
      return 'end'
    })
    chat.text = 'second'
    chat.submit(around)
    await settled()
    expect(sentWords()).toEqual([])
    expect(await chat.alone(thread, () => Promise.resolve('end'))).toBeUndefined()
    chat.newThread()
    chat.text = 'elsewhere'
    done()
    await rewinding
    await waitFor(() => expect(sentWords()).toEqual(['second']))
    expect(chat.text).toBe('elsewhere')
  })
  test('Stop ends a compaction at once, whatever its engine does, and says so (lxorb/orden-issues#2031)', async () => {
    const chat = await asked()
    const signals: AbortSignal[] = []
    const compact = vi.fn((_thread: Thread, _focus: string | undefined, signal: AbortSignal) => {
      signals.push(signal)
      return new Promise<void>(() => undefined)
    })
    ;(engine as unknown as { compact: unknown }).compact = compact
    const before = chat.thread?.turns.length ?? 0
    chat.compact()
    await waitFor(() => expect(compact).toHaveBeenCalled())
    chat.stop()
    await waitFor(() => expect(chat.busy).toBe(false))
    expect(signals[0]?.aborted).toBe(true)
    expect(chat.trouble).toBeNull()
    expect(chat.thread?.turns).toHaveLength(before + 1)
    expect(chat.thread?.turns.at(-1)?.parts).toEqual([{ kind: 'notice', code: 'stopped', text: '' }])
  })
  test('says a compaction failed only in the thread it failed in', async () => {
    const chat = await asked()
    let fail: (error: Error) => void = () => undefined
    const compact = vi.fn(() => new Promise<void>((_, reject) => (fail = reject)))
    ;(engine as unknown as { compact: unknown }).compact = compact
    chat.compact()
    await waitFor(() => expect(compact).toHaveBeenCalled())
    chat.newThread()
    fail(new Error('too long'))
    await waitFor(() => expect(chat.busy).toBe(false))
    await settled()
    expect(chat.trouble).toBeNull()
    chat.ensure()
    chat.compact()
    expect(chat.trouble).toBe('Nothing to compact')
  })
  test('a failed compaction says why, keeps the model, and the next one starts without its trouble (lxorb/orden-issues#3147)', async () => {
    const chat = await asked()
    const thread = chat.thread!
    const { model } = thread
    thread.usage = { ...thread.usage, input: 150_000 }
    thread.autocompact = 100_000
    const compact = vi.fn((): Promise<unknown> => Promise.reject(new Error('too long')))
    ;(engine as unknown as { compact: unknown }).compact = compact
    ticking.answer = { id: 'switch', ticked: false }
    expect(await chat.chooseModel('p', 'other')).toBe(false)
    expect(thread.model).toBe(model)
    expect(chat.trouble).toBe('too long')
    compact.mockResolvedValueOnce({ kind: 'summary', model: 'm', summary: 'Herons wait.' })
    chat.compact()
    await waitFor(() => expect(chat.busy).toBe(false))
    expect(compactionIn(thread.turns)?.summary).toBe('Herons wait.')
    expect(chat.trouble).toBeNull()
  })
  test('stops the answer of a chat archived while it answers, and keeps its whole queue unsent, the message being changed too', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    await queuedBehind(chat)
    chat.text = 'third'
    chat.submit(around)
    chat.holdQueued(chat.queue[0]!.id)
    void chat.archive(id)
    await waitFor(() => expect(chat.thread?.id).not.toBe(id))
    await waitFor(() => expect(chat.running).not.toContain(id))
    await settled()
    expect(sentWords()).toEqual(['first'])
    const queued = (chat as unknown as { queued: Record<string, { text: string }[]> }).queued
    expect(queued[id]?.map((one) => one.text)).toEqual(['second', 'third'])
    expect(chat.holding).toBeNull()
  })
  test('keeps a queued message let go by another chat coming to the front in its own chat where it cannot be sent', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    await heldAfterAnswer(chat)
    const { ai } = await import('../../../ai-providers/src/store.svelte')
    const gone = vi.spyOn(ai, 'provider').mockReturnValue(null)
    chat.newThread()
    await settled()
    gone.mockRestore()
    expect(chat.text).toBe('my draft')
    const queued = (chat as unknown as { queued: Record<string, { text: string }[]> }).queued
    expect(queued[id]?.map((one) => one.text)).toEqual(['second'])
  })
  test('keeps a held queued message unsent in its place when a rewind takes the field', async () => {
    const chat = await asked()
    await heldAfterAnswer(chat)
    chat.fill(chat.thread!, 'first')
    expect([chat.holding, chat.text]).toEqual([null, 'first\n\nmy draft'])
    expect(chat.queue.map((one) => one.text)).toEqual(['second'])
    await settled()
    expect(sentWords()).toEqual(['first'])
  })
  type Chat = Awaited<ReturnType<typeof asked>>
  test.each([
    ['archived', async (chat: Chat, id: string) => void chat.archive(id)],
    ['given to a rewind', async (chat: Chat) => chat.fill(chat.thread!, '')],
    [
      'left where its provider is gone',
      async (chat: Chat) => {
        const { ai } = await import('../../../ai-providers/src/store.svelte')
        vi.spyOn(ai, 'provider').mockReturnValue(null)
        chat.newThread()
      },
    ],
  ])('keeps a held queued message unsent once the chat is %s while its answer is still written', async (_, act) => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    const answer = await queuedBehind(chat)
    chat.holdQueued(chat.queue[0]!.id)
    let write: () => void = () => undefined
    slow.write = new Promise<void>((resolve) => (write = resolve))
    answer()
    await waitFor(() => expect([chat.busy, disk.held.size]).toEqual([false, 1]))
    await act(chat, id)
    slow.write = null
    write()
    await settled()
    expect(sentWords()).toEqual(['first'])
    const queued = (chat as unknown as { queued: Record<string, { text: string }[]> }).queued
    expect(queued[id]?.map((one) => one.text)).toEqual(['second'])
  })
})
describe('a note made of a thread', () => {
  beforeEach(() => {
    place.noteFrom.mockClear()
  })
  async function openIn(space: string, front: string) {
    const thread = await had(space, 'Plan', 1_000)
    const chat = await opened(['work', 'home'], space)
    await chat.openThread(thread.id, false)
    chat.here(front)
    place.activeSpaceId = front
    return chat
  }
  const said = (chat: { thread: Thread | null }) =>
    chat.thread?.turns.flatMap((turn) => turn.parts.flatMap((part) => (part.kind === 'notice' ? [part.text] : [])))
  test('a chat whose space is gone reads no other one', async () => {
    const chat = await openIn('home', 'work')
    const [work, home] = place.spaces.splice(0, 2)
    if (!work || !home) throw new Error('two spaces')
    place.spaces.push(work)
    const front = Object.assign(place, { activeSpace: work })
    try {
      expect(chat.root).toBeNull()
    } finally {
      place.spaces.push(home)
      Reflect.deleteProperty(front, 'activeSpace')
    }
  })
  test('is written in the thread’s own space, not the one in front', async () => {
    const chat = await openIn('work', 'home')
    await chat.exportThread()
    expect(place.noteFrom.mock.calls.map((call) => call[1])).toEqual(['/notes/Work'])
  })
  test('is refused, and says so, where the thread’s space may only be read', async () => {
    const chat = await openIn('work', 'home')
    place.noteFrom.mockResolvedValueOnce(null)
    await chat.noteFrom('# Answer\n')
    expect(place.noteFrom).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(said(chat)).toEqual(['Save as a note: you can only read this space']))
  })
  test('is refused, and says so, where the thread’s space is not on this device', async () => {
    const chat = await openIn('work', 'home')
    if (chat.thread) chat.thread.space = 'gone'
    await chat.noteFrom('# Answer\n')
    expect(place.noteFrom).not.toHaveBeenCalled()
    await waitFor(() => expect(said(chat)).toEqual(['Save as a note: no such space']))
  })
})
describe('a chat while it answers', () => {
  beforeEach(() => {
    engine.send.mockReset()
    engine.steer = vi.fn((_thread: Thread, _text: string) => Promise.resolve(false))
  })
  const around = { front: null, selection: '' }
  test('a deleted chat stops all the work it started', async () => {
    const chat = await asked(['work', 'home'])
    const id = String(chat.thread?.id)
    const tasks = await tasksHere()
    const { helpers } = await import('../helpers/helpers.svelte')
    const { newThread } = await import('../chat/threads')
    const note = newThread('work', 'p', 'm')
    const open = chat.thread
    if (!open) throw new Error('open')
    helpers.startedUnder(open, note)
    const batch = vi.fn()
    const under = vi.fn()
    const other = vi.fn()
    tasks.add({ thread: id, kind: 'batch', label: 'Inbox/', stop: batch })
    tasks.add({ thread: note.id, kind: 'subtask', label: 'deeper', helper: 'h2', stop: under })
    tasks.add({ thread: 'elsewhere', kind: 'loop', label: 'keep on', stop: other })
    await chat.remove(id)
    await waitFor(() => expect(batch).toHaveBeenCalled())
    expect(under).toHaveBeenCalled()
    expect(other).not.toHaveBeenCalled()
    expect(tasks.of(id)).toEqual([])
    expect(deleted).toEqual([`work/${id}`])
    tasks.stop('elsewhere')
  })
  test('Stop and delete end a run_agent helper on the panel’s road', async () => {
    const chat = await asked(['work', 'home'])
    const id = String(chat.thread?.id)
    await settled()
    const { helpers } = await import('../helpers/helpers.svelte')
    const parent = chat.threadOf(id)
    if (!parent) throw new Error('held')
    const signals: AbortSignal[] = []
    engine.send.mockImplementation(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void, signal?: AbortSignal) =>
        new Promise<void>((resolve) => {
          answerTurns(thread, draft, on)
          if (signal) signals.push(signal)
          signal?.addEventListener('abort', () => {
            on({ type: 'done', stop: 'stopped' })
            resolve()
          })
        }),
    )
    const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' } as const
    const roads = {
      offered: () => Promise.resolve([{ provider, models: [] }]),
      run: (thread: Thread, text: string, signal: AbortSignal) => {
        chat.adopt(thread)
        return chat.turn(thread, text, { signal })
      },
    }
    const ask = {
      parent,
      space: 'work',
      prompt: 'Fix every note in Inbox',
      description: 'inbox',
      model: '',
      mode: parent.mode,
    }
    try {
      const first = await helpers.start(ask, roads)
      if ('refused' in first) throw new Error(first.refused)
      await waitFor(() => expect(signals).toHaveLength(1))
      chat.stop()
      await waitFor(() => expect(signals[0]?.aborted).toBe(true))
      expect((parent as Thread & { helpers?: string[] }).helpers).toEqual([first.id])
      const second = await helpers.start(ask, roads)
      if ('refused' in second) throw new Error(second.refused)
      await waitFor(() => expect(signals).toHaveLength(2))
      await chat.remove(id)
      await waitFor(() => expect(signals[1]?.aborted).toBe(true))
    } finally {
      engine.send.mockReset()
    }
  })
  test('a delete refused leaves the work the chat started running', async () => {
    const chat = await asked(['work', 'home'])
    const id = String(chat.thread?.id)
    await settled()
    const tasks = await tasksHere()
    const loop = vi.fn()
    tasks.add({ thread: id, kind: 'loop', label: 'keep on', stop: loop })
    refusing.delete = true
    await chat.remove(id)
    await settled()
    expect(chat.heads.map((one) => one.id)).toContain(id)
    expect(loop).not.toHaveBeenCalled()
    tasks.stop(id)
  })
  async function answeringOn() {
    const chat = await asked(['work', 'home'])
    engine.send.mockImplementationOnce(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void, signal?: AbortSignal) =>
        new Promise<void>((resolve) => {
          answerTurns(thread, draft, on)
          signal?.addEventListener('abort', () => resolve())
        }),
    )
    chat.text = 'go on'
    chat.submit(around)
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    return { chat, id: String(chat.thread?.id) }
  }
  test('stays deleted once deleted while it answers', async () => {
    const { chat, id } = await answeringOn()
    await chat.remove(id)
    await settled()
    expect(deleted).toEqual([`work/${id}`])
    expect(kept.get('work')?.has(id)).toBe(false)
    expect(chat.heads.map((one) => one.id)).not.toContain(id)
  })
  test('stays deleted once deleted in another window that was not heard, and goes here when it is changed', async () => {
    const chat = await asked()
    const { id } = chat.thread!
    await settled()
    kept.get('work')?.delete(id)
    await chat.saw(id)
    await waitFor(() => expect(chat.thread?.id).not.toBe(id))
    await settled()
    expect(kept.get('work')?.has(id)).toBe(false)
    expect(chat.heads.map((one) => one.id)).not.toContain(id)
  })
  test('stays deleted once deleted in another window while it answers here', async () => {
    const { chat, id } = await answeringOn()
    kept.get('work')?.delete(id)
    fromWindowB('thread-deleted', { id, space: 'work' })
    await settled()
    expect(kept.get('work')?.has(id)).toBe(false)
    expect(chat.heads.map((one) => one.id)).not.toContain(id)
    expect(chat.thread?.id).not.toBe(id)
  })
  test('keeps a first message on its way in the space it was asked in', async () => {
    const chat = await opened(['work', 'home'])
    await settled()
    let go: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (go = resolve))
    engine.send.mockImplementationOnce(async (thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      await gate
      answerTurns(thread, draft, on)
      on({ type: 'done', stop: 'end' })
    })
    chat.text = 'what is in my work notes'
    chat.submit(around)
    const id = String(chat.thread?.id)
    chat.here('home')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    go()
    await waitFor(() => expect(chat.busy).toBe(false))
    await settled()
    expect(chat.thread?.space).toBe('work')
    expect(kept.get('work')?.has(id)).toBe(true)
    expect(kept.get('home')?.has(id) ?? false).toBe(false)
  })
  test('keeps the message and its answer on Ask again where the provider is gone', async () => {
    const answer: Turn = {
      id: 'm1',
      role: 'model',
      at: 2,
      parts: [{ kind: 'text', text: 'the answer' }],
    }
    const chat = await asked(['work'], 'gone', [answer])
    const { ai } = await import('../../../ai-providers/src/api')
    const gone = vi.spyOn(ai, 'provider').mockReturnValue(null)
    chat.retry()
    gone.mockRestore()
    expect(chat.thread?.turns.map((one) => one.id)).toEqual(['u1', 'm1'])
    expect(chat.trouble).toBeTruthy()
    expect(engine.send).not.toHaveBeenCalled()
  })
  test('a branch the disk will not keep still opens, and its refusal is handled', async () => {
    const chat = await asked(['work', 'home'])
    const from = chat.thread!.id
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    onTestFinished(() => {
      process.off('unhandledRejection', unhandled)
      refusing.write = false
    })
    refusing.write = true
    chat.branch()
    await settled()
    expect(chat.thread?.id).not.toBe(from)
    expect(unhandled).not.toHaveBeenCalled()
  })
  test('Ask again asks nothing where another window asked something since', async () => {
    const chat = await asked()
    const thread = chat.thread!
    await settled()
    const { head, body } = kept.get('work')!.get(thread.id)!
    const newer = JSON.parse(body) as Thread
    newer.turns.push({ id: 'b1', role: 'you', at: 9, parts: [], draft: { text: 'From B', attachments: [] } })
    kept.get('work')?.set(thread.id, { head, body: JSON.stringify(newer) })
    engine.send.mockClear()
    chat.retry()
    await waitFor(() => expect(chat.running).toEqual([]))
    await settled()
    expect(engine.send).not.toHaveBeenCalled()
    expect(onDisk(thread.id)?.turns.map((one) => one.id)).toEqual(newer.turns.map((one) => one.id))
  })
  test('Ask again sends the message at its first time, so what the first try changed is its own', async () => {
    const chat = await asked(['work', 'home'])
    const thread = chat.thread!
    thread.turns.push({ id: 'm1', role: 'model', at: 2, parts: [] })
    engine.send.mockImplementationOnce((into, draft, on) => {
      const you: Turn = { id: 'u2', role: 'you', at: 5_000, parts: [], draft }
      into.turns.push(you)
      on({ type: 'turn', turn: you })
      on({ type: 'done', stop: 'end' })
      return Promise.resolve()
    })
    chat.retry()
    await waitFor(() => expect(thread.turns.map((one) => one.id)).toEqual(['u2']))
    expect(thread.turns[0]?.at).toBe(1)
  })
  test('Ask again tells the engine the chat was cut before it sends the message again', async () => {
    const chat = await asked(['work', 'home'])
    const thread = chat.thread!
    thread.turns.push({ id: 'm1', role: 'model', at: 2, parts: [] })
    const order: string[] = []
    const rewound = vi.fn((cut: Thread) => {
      order.push(`rewound:${cut.turns.length}`)
    })
    ;(engine as unknown as { rewound: unknown }).rewound = rewound
    onTestFinished(() => {
      delete (engine as unknown as { rewound?: unknown }).rewound
    })
    engine.send.mockImplementationOnce((into, _draft, on) => {
      order.push(`send:${into.turns.length}`)
      on({ type: 'done', stop: 'end' })
      return Promise.resolve()
    })
    chat.retry()
    await waitFor(() => expect(order).toEqual(['rewound:0', 'send:0']))
    expect(rewound).toHaveBeenCalledWith(thread)
  })
  test.each([
    ['refused', (refuse: () => void) => refuse(), 'down'],
    ['stopped', (_: () => void, stop: () => void) => stop(), null],
  ] as const)(
    'Ask again leaves the message and its answer in the file until the message is asked, and in the chat when it is %s before',
    async (_, act, trouble) => {
      const compaction = { upTo: 'u1', kind: 'summary', model: 'm', summary: 'so far' } as const
      const parts = [{ ...COMPACTED, compaction }]
      const chat = await asked(['work', 'home'], 'p', [{ id: 'm1', role: 'model', at: 2, parts }])
      const thread = chat.thread!
      const { keepThread } = await import('../chat/threads')
      const inFile = () => onDisk(thread.id)?.turns.map((one) => one.id)
      let refuse: () => void = () => undefined
      engine.send.mockImplementationOnce(
        (_thread, _draft, _on, signal?: AbortSignal) =>
          new Promise<void>((resolve, reject) => {
            refuse = () => reject(new Error('down'))
            signal?.addEventListener('abort', () => resolve())
          }),
      )
      await settled()
      chat.retry()
      await waitFor(() => expect(engine.send).toHaveBeenCalled())
      expect(thread.turns).toEqual([])
      await keepThread(thread)
      expect(inFile()).toEqual(['u1', 'm1'])
      act(refuse, () => chat.stop())
      await waitFor(() => expect(chat.busy).toBe(false))
      expect(chat.trouble).toBe(trouble)
      expect(thread.turns.map((one) => one.id)).toEqual(['u1', 'm1'])
      expect(compactionIn(thread.turns)).toEqual(compaction)
      expect(inFile()).toEqual(['u1', 'm1'])
    },
  )
  function held(): () => void {
    let go: () => void = () => undefined
    gathering.gate = new Promise<void>((resolve) => (go = resolve))
    return () => {
      go()
      gathering.gate = Promise.resolve()
    }
  }
  function stoppable(done: EngineEvent = { type: 'done', stop: 'stopped' }) {
    engine.send.mockImplementationOnce(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void, signal?: AbortSignal) =>
        new Promise<void>((resolve) => {
          answerTurns(thread, draft, on)
          const end = () => {
            on(done)
            resolve()
          }
          if (signal?.aborted) end()
          else signal?.addEventListener('abort', end)
        }),
    )
  }
  const words = (thread: Thread | null) =>
    (thread?.turns ?? []).filter((one) => one.role === 'you').map((one) => one.draft?.text)
  const writtenThere = async (chat: Awaited<ReturnType<typeof asked>>) => {
    const { id } = chat.thread!
    const { head, body } = kept.get('work')!.get(id)!
    const newer = JSON.parse(body) as Thread
    newer.turns.push({ id: 'b1', role: 'you', at: 9, parts: [], draft: { text: 'from B', attachments: [] } })
    kept.get('work')?.set(id, { head, body: JSON.stringify(newer) })
    fromWindowB('thread-written', { id })
    await waitFor(() => expect(words(chat.thread)).toContain('from B'))
    await settled()
  }
  test.each(['queued', 'steered'])('words %s before Stop stay when another window writes in the chat', async (how) => {
    const chat = await asked()
    await settled()
    engine.steer = vi.fn(() => new Promise<boolean>(() => undefined))
    engine.send.mockClear()
    stoppable()
    chat.send('first')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    chat.text = 'later'
    if (how === 'steered') chat.steer()
    else chat.submit(around)
    chat.stop()
    await waitFor(() => expect(chat.running).toEqual([]))
    await settled()
    await writtenThere(chat)
    expect(chat.queue.map((one) => one.text)).toEqual(['later'])
    expect(engine.send).toHaveBeenCalledTimes(1)
  })
  test('an engine that could not be stopped leaves the chat failed, not stopped (lxorb/orden-issues#2978)', async () => {
    const chat = await asked()
    await settled()
    engine.send.mockClear()
    stoppable({ type: 'done', stop: 'error', error: 'OpenCode failed' })
    chat.send('first')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    chat.stop()
    await waitFor(() => expect(chat.running).toEqual([]))
    expect(chat.thread?.state).toBe('error')
  })
  test('words written after Stop go once the stopped answer has ended, after those from before it', async () => {
    const chat = await asked()
    await settled()
    engine.send.mockClear()
    stoppable()
    chat.send('first')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    chat.send('before')
    chat.stop()
    chat.send('after')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(3))
    expect(engine.send.mock.calls.map(([, draft]) => draft.text)).toEqual(['first', 'before', 'after'])
  })
  test('Stop waits for no list of models, and keeps the message in the chat', async () => {
    const chat = await asked(['work', 'home'])
    await settled()
    const models = vi.fn(() => new Promise<never[]>(() => undefined))
    engine.models = models
    stoppable()
    chat.text = 'my new question'
    chat.submit(around)
    await waitFor(() => expect(models).toHaveBeenCalled())
    chat.stop()
    await waitFor(() => expect(chat.busy).toBe(false))
    await settled()
    expect(words(chat.thread)).toEqual(['old question', 'my new question'])
    expect(kept.get('work')?.get(String(chat.thread?.id))?.body).toContain('my new question')
  })
  test('Stop waits for nothing that is gathered, and the message waits in the queue with all it carries', async () => {
    const chat = await asked(['work', 'home'])
    await settled()
    const go = held()
    engine.send.mockClear()
    const chip = { kind: 'words' as const, id: 'my file', label: 'my file', text: 'Herons wade.' }
    const beside = { front: null, selection: 'the shore' }
    chat.text = 'my new question'
    chat.chips = [chip]
    chat.submit(beside)
    await waitFor(() => expect(gathering.asked).toBe(1))
    chat.stop()
    await waitFor(() => expect(chat.busy).toBe(false))
    expect(chat.queue).toMatchObject([{ text: 'my new question', chips: [chip], around: beside }])
    go()
    await settled()
    expect(engine.send).not.toHaveBeenCalled()
    expect(words(chat.thread)).toEqual(['old question'])
    chat.steerQueued(chat.queue[0]!.id)
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    expect(engine.send.mock.calls[0]?.[1].attachments).toContainEqual({ label: 'my file', text: 'Herons wade.' })
  })
  test('a new chat stopped while the locks are slow sends what is asked next', async () => {
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    const locks = fakeLocks()
    let go: () => void = () => undefined
    const slowly = new Promise<void>((resolve) => (go = resolve))
    const request = (name: string, ...rest: [LockOptions, LockGrantedCallback<unknown>]) =>
      (name.startsWith('orden-ai-answer:') ? slowly : Promise.resolve()).then(() => locks.request(name, ...rest))
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { query: () => locks.query(), request } })
    onTestFinished(() => {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
    })
    const chat = await opened()
    chat.newThread()
    engine.send.mockClear()
    chat.send('first')
    await settled()
    chat.stop()
    await waitFor(() => expect(chat.busy).toBe(false))
    chat.send('second')
    await settled()
    go()
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
    expect(chat.answeredElsewhere).toBe(false)
    expect(chat.queue).toEqual([])
  })
  test('Stop ends at once an answer that waits for the chat to be read, and its words wait in the queue', async () => {
    const chat = await asked()
    await settled()
    let go: () => void = () => undefined
    slow.read = new Promise<void>((resolve) => (go = resolve))
    fromWindowB('thread-written', { id: chat.thread!.id })
    engine.send.mockClear()
    chat.send('my new question')
    await settled()
    expect(chat.busy).toBe(true)
    chat.stop()
    await waitFor(() => expect(chat.busy).toBe(false))
    expect(chat.queue.map((one) => one.text)).toEqual(['my new question'])
    go()
    await settled()
    expect(engine.send).not.toHaveBeenCalled()
    chat.send('and another')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
  })
  test('starts a new chat while the first message of the open one is gathered', async () => {
    const chat = await opened()
    chat.newThread()
    const first = String(chat.thread?.id)
    const go = held()
    chat.text = 'the first question'
    chat.submit(around)
    expect(chat.busy).toBe(true)
    chat.newThread()
    expect(chat.thread?.id).not.toBe(first)
    go()
    await settled()
    expect(words(chat.thread)).toEqual([])
  })
  test('asks nothing of a chat deleted while its message is gathered', async () => {
    const chat = await asked(['work', 'home'])
    const id = String(chat.thread?.id)
    await settled()
    const go = held()
    chat.text = 'my new question'
    chat.submit(around)
    await chat.remove(id)
    go()
    await settled()
    expect(engine.send).not.toHaveBeenCalled()
    expect(kept.get('work')?.has(id)).toBe(false)
  })
  test('sends next the words steered in that the answer never took', async () => {
    const chat = await asked(['work', 'home'])
    await settled()
    let answer: () => void = () => undefined
    engine.send.mockImplementationOnce(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void) =>
        new Promise<void>((resolve) => {
          answerTurns(thread, draft, on)
          answer = () => {
            on({ type: 'done', stop: 'end' })
            resolve()
          }
        }),
    )
    chat.text = 'first'
    chat.submit(around)
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    chat.text = 'and shorter'
    chat.steer()
    expect(chat.text).toBe('')
    answer()
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
    const sent = engine.send.mock.calls as unknown as [unknown, Draft][]
    expect(sent.map((call) => call[1].text)).toEqual(['first', 'and shorter'])
  })
  test('follows the reader again once a first message refused before any turn is back', async () => {
    const chat = await opened(['work', 'home'])
    await settled()
    const go = held()
    engine.send.mockImplementationOnce(() => Promise.reject(new Error('down')))
    chat.text = 'first'
    chat.submit(around)
    chat.here('home')
    go()
    await waitFor(() => expect(chat.trouble).toBe('down'))
    await settled()
    expect(chat.thread?.turns).toEqual([])
    expect(chat.thread?.space).toBe('home')
  })
  test('keeps writing a chat whose delete was refused', async () => {
    const chat = await asked(['work', 'home'])
    const id = String(chat.thread?.id)
    await settled()
    refusing.delete = true
    await chat.remove(id)
    await chat.openThread(id, false)
    await chat.rename('Plan, still here', id)
    await settled()
    expect(chat.heads.map((one) => one.id)).toContain(id)
    expect(kept.get('work')?.get(id)?.body).toContain('Plan, still here')
  })
  test('sends next only the steered words the answer never took, once', async () => {
    const chat = await asked(['work', 'home'])
    await settled()
    const go = held()
    let ready = false
    let hear: (event: EngineEvent) => void = () => undefined
    let answer: () => void = () => undefined
    engine.send.mockImplementationOnce(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void) =>
        new Promise<void>((resolve) => {
          answerTurns(thread, draft, on)
          ready = true
          hear = on
          answer = () => {
            on({ type: 'done', stop: 'end' })
            resolve()
          }
        }),
    )
    engine.steer = vi.fn((thread: Thread, text: string) => {
      if (!ready) return Promise.resolve(false)
      const turn = {
        id: crypto.randomUUID(),
        role: 'you' as const,
        at: 1,
        parts: [],
        steered: true,
        draft: { text, attachments: [] },
      }
      thread.turns.push(turn)
      hear({ type: 'turn', turn })
      return Promise.resolve(true)
    })
    chat.text = 'first'
    chat.submit(around)
    chat.text = 'A'
    chat.steer()
    await settled()
    go()
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    chat.text = 'B'
    chat.steer()
    await settled()
    answer()
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
    await settled()
    const sent = engine.send.mock.calls as unknown as [unknown, Draft][]
    expect(sent.map((call) => call[1].text)).toEqual(['first', 'A'])
    expect(words(chat.thread).filter((one) => one === 'B')).toHaveLength(1)
  })
  test('keeps the provider picked for a fresh chat whose first message is refused', async () => {
    const chat = await opened()
    await settled()
    await chat.chooseModel('other', 'm2')
    engine.send.mockImplementationOnce(() => Promise.reject(new Error('down')))
    chat.text = 'first'
    chat.submit(around)
    await waitFor(() => expect(chat.trouble).toBe('down'))
    await settled()
    expect([chat.thread?.provider, chat.thread?.model]).toEqual(['other', 'm2'])
  })
  test('goes on with what it began with when another model, effort and speed are chosen, and the next one has them (lxorb/orden-issues#2845)', async () => {
    const chat = await asked()
    const thread = chat.thread!
    const { ai } = await import('../../../ai-providers/src/store.svelte')
    const provider = ai.providerFor('ask')!
    vi.spyOn(ai, 'provider').mockImplementation((id) => ({ ...provider, id }))
    chat.known.by = {
      p: [{ id: 'm', name: 'M', efforts: ['auto', 'high'], window: 200_000 } as never],
      q: [{ id: 'theirs', name: 'Theirs', efforts: ['auto', 'high'], fast: true, window: 32_000 } as never],
    }
    const used = { input: 700, cached: 0, output: 1, reasoning: 0, window: 200_000 }
    const runsWith = () => ({
      provider: thread.provider,
      model: thread.model,
      effort: thread.effort,
      fast: !!thread.fast,
    })
    engine.release.mockClear()
    stoppable()
    chat.text = 'second'
    chat.submit(around)
    await waitFor(() => expect(words(thread).at(-1)).toBe('second'))
    const began = runsWith()
    thread.usage = used
    await chat.chooseModel('q', 'theirs')
    chat.setEffort('high')
    chat.setFast(true)
    chat.setMode('auto')
    const chosen = { provider: 'q', model: 'theirs', effort: 'high', fast: true }
    expect(runsWith()).toEqual(began)
    expect(chat.head).toMatchObject({ ...chosen, mode: 'auto', usage: used })
    expect(thread.mode).toBe('auto')
    expect(engine.release).not.toHaveBeenCalled()
    await waitFor(() => expect(onDisk(thread.id)).toMatchObject(chosen))
    chat.stop()
    await waitFor(() => expect(chat.busy).toBe(false))
    expect(runsWith()).toEqual(chosen)
    expect(chat.head?.usage).toMatchObject({ input: 0, window: 32_000 })
    await waitFor(() => expect(engine.release).toHaveBeenCalledTimes(1))
    chat.known.by = { q: [{ id: 'unmeasured', name: 'Unmeasured', efforts: ['auto'], window: null } as never] }
    await chat.chooseModel('q', 'unmeasured')
    expect(thread.usage.window).toBeNull()
  })
  test('keeps the message of a chat whose delete was refused while it was gathered', async () => {
    const chat = await asked(['work', 'home'])
    const id = String(chat.thread?.id)
    await settled()
    const go = held()
    stoppable()
    let refuse: () => void = () => undefined
    refusing.delete = true
    refusing.after = new Promise<void>((resolve) => (refuse = resolve))
    chat.text = 'my new question'
    chat.submit(around)
    await waitFor(() => expect(gathering.asked).toBe(1))
    const removing = chat.remove(id)
    await settled()
    go()
    await settled()
    refuse()
    await removing
    await waitFor(() => expect(chat.busy).toBe(false))
    await settled()
    expect(chat.heads.map((one) => one.id)).toContain(id)
    expect(chat.queue.map((one) => one.text)).toEqual(['my new question'])
  })
})
describe('the panel’s chats and their helpers (#1062)', () => {
  test('list and count only the chats the reader started; a helper opens from its parent', async () => {
    const parent = await had('work', 'Serie 6', 3_000)
    const { keepThread } = await import('../chat/threads')
    const helper = await had('work', '↳ Serie 06 – Aufgabe 5', 4_000)
    helper.parent = parent.id
    await keepThread(helper)
    await had('home', 'Garden', 2_000)
    const chat = await opened(['work', 'home'])
    await waitFor(() => expect(chat.every).toHaveLength(3))
    expect(chat.heads.map((one) => one.title)).toEqual(['Serie 6', 'Garden'])
    await chat.openThread(helper.id, false)
    expect(chat.head).toMatchObject({ id: helper.id, parent: parent.id })
  })
  test('list a helper whose parent is gone, so it is not lost', async () => {
    const { keepThread } = await import('../chat/threads')
    const helper = await had('work', '↳ Aufgabe 5', 4_000)
    helper.parent = 'deleted-long-ago'
    await keepThread(helper)
    const chat = await opened()
    await waitFor(() => expect(chat.heads.map((one) => one.title)).toEqual(['↳ Aufgabe 5']))
  })
  test('take the helpers kept before they said whose they were out of the list, once', async () => {
    const { keepThread, readThread } = await import('../chat/threads')
    const parent = await had('work', 'Serie 6', 3_000)
    const helper = await had('work', '↳ Aufgabe 5', 4_000)
    const deeper = await had('work', '↳ Aufgabe 5b', 4_500)
    const subtask = await had('work', 'check the proof', 4_200)
    const fork = await had('work', 'Serie 6', 5_000)
    Object.assign(parent, { helpers: [helper.id, deeper.id, subtask.id, fork.id] })
    Object.assign(helper, { helpers: [deeper.id] })
    await keepThread(parent)
    await keepThread(helper)
    const chat = await opened()
    await waitFor(() => expect(chat.heads.map((one) => one.title)).toEqual(['Serie 6', 'Serie 6']))
    expect(chat.heads.map((one) => one.id).sort()).toEqual([parent.id, fork.id].sort())
    expect((await readThread('work', deeper.id))?.parent).toBe(helper.id)
    expect((await readThread('work', subtask.id))?.parent).toBe(parent.id)
    expect(localStorage.getItem('orden:ai-helpers-parented:work')).toBe('true')
    expect(chat.every).toHaveLength(5)
  })
})
describe('a chat’s unread mark (#1064)', () => {
  test('comes with an answer, goes once seen, and both outlast a restart', async () => {
    engine.send.mockImplementationOnce((thread, draft, on) => {
      answerTurns(thread, draft, on)
      on({ type: 'turn', turn: thread.turns.at(-1)! })
      return Promise.resolve()
    })
    const chat = await opened()
    chat.text = 'how far is the moon'
    chat.submit({ front: null, selection: '' })
    const asked = String(chat.thread?.id)
    await waitFor(() => expect(chat.unread.has(asked)).toBe(true))
    const again = await launched()
    again.know(['work'])
    await waitFor(() => expect(again.unread.has(asked)).toBe(true))
    await again.saw(asked)
    expect(again.unread.has(asked)).toBe(false)
    const third = await launched()
    third.know(['work'])
    await waitFor(() => expect(third.every.map((one) => one.id)).toContain(asked))
    expect(third.unread.has(asked)).toBe(false)
  })
  test('comes with a question for the reader, before the answer is over', async () => {
    let release: () => void = () => undefined
    engine.send.mockImplementationOnce((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      thread.turns.push({ id: 'y', role: 'you', at: 1, parts: [], draft })
      const part = {
        kind: 'tool',
        id: 'c1',
        verb: 'edit_note',
        args: {},
        state: 'asking',
      } as const
      thread.turns.push({ id: 'm', role: 'model', at: 1, parts: [part] })
      on({ type: 'part', turn: 'm', index: 0, part })
      return new Promise<void>((done) => (release = done))
    })
    const chat = await opened()
    chat.text = 'tidy Birds'
    chat.submit({ front: null, selection: '' })
    const asked = String(chat.thread?.id)
    await waitFor(() => expect(chat.unread.has(asked)).toBe(true))
    expect(chat.running).toContain(asked)
    release()
  })
  test('a helper’s answer is its chat’s, and a command’s line is one too', async () => {
    const parent = await had('work', 'Serie 6', 3_000)
    const { keepThread } = await import('../chat/threads')
    const helper = await had('work', '↳ Aufgabe 5', 4_000)
    helper.parent = parent.id
    await keepThread(helper)
    const chat = await opened()
    await waitFor(() => expect(chat.every).toHaveLength(2))
    expect(chat.unread.size).toBe(0)
    chat.answered(await heldBy(chat, helper.id))
    expect([...chat.unread]).toEqual([parent.id])
    await chat.saw(parent.id)
    expect(chat.unread.size).toBe(0)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1)
    chat.line(chat.threadOf(parent.id)!, '↳ done')
    expect([...chat.unread]).toEqual([parent.id])
  })
  test('archiving a chat takes its mark down, and a listed one keeps its own until seen (#2050)', async () => {
    const shelved = await had('work', 'Serie 6', 3_000)
    const listed = await had('work', 'Serie 7', 4_000)
    const chat = await opened()
    await waitFor(() => expect(chat.every).toHaveLength(2))
    for (const { id } of [shelved, listed]) chat.answered(await heldBy(chat, id))
    expect(chat.unread.size).toBe(2)
    void chat.archive(shelved.id)
    await waitFor(() => expect([...chat.unread]).toEqual([listed.id]))
    await chat.saw(listed.id)
    expect(chat.unread.size).toBe(0)
  })
})
describe('an answer on its way', () => {
  async function answering() {
    const chat = await opened()
    const model: Turn = { id: 'answer', role: 'model', at: 2, parts: [] }
    const engaged: { on: (event: EngineEvent) => void; end: () => void; thread: Thread }[] = []
    engine.send.mockImplementation(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void) =>
        new Promise<void>((resolve) => {
          const you: Turn = { id: 'message', role: 'you', at: 1, parts: [], draft }
          thread.turns.push(you, model)
          on({ type: 'turn', turn: you })
          on({ type: 'turn', turn: model })
          engaged.push({ on, thread, end: resolve })
        }),
    )
    chat.send('Tidy the herons')
    await waitFor(() => expect(engaged).toHaveLength(1))
    const [one] = engaged
    if (!one) throw new Error('never asked')
    const written = () => onDisk(one.thread.id)
    const word = (text: string) => {
      const part = { kind: 'text', text } as const
      model.parts[0] = part
      one.on({ type: 'part', turn: model.id, index: 0, part })
    }
    return { chat, model, one, written, word }
  }
  test('has the message written down as it begins, and that it is still answering', async () => {
    const { written } = await answering()
    await waitFor(() => {
      const thread = written()
      expect(thread?.turns.map((one) => one.id)).toEqual(['message', 'answer'])
      expect(thread?.answering).toBe('answer')
    })
  })
  test('takes what another window changed about it, writes it down and says so', async () => {
    const { one, written } = await answering()
    await waitFor(() => expect(written()?.answering).toBe('answer'))
    fromWindowB('thread-fields', { id: 'asked', what: { id: one.thread.id, fields: { title: 'Herons', pinned: 7 } } })
    await waitFor(() => expect(toldOthers('answered')).toMatchObject([{ id: 'asked', done: true }]))
    expect(written()).toMatchObject({ title: 'Herons', pinned: 7 })
  })
  test('has its words written when the window goes, without waiting for the answer', async () => {
    const { written, word } = await answering()
    word('Herons stand')
    const { settleUp } = await import('../../../parting/src/api')
    settleUp()
    await waitFor(() => expect(written()?.turns[1]?.parts[0]).toEqual({ kind: 'text', text: 'Herons stand' }))
  })
  test('has its words written every few seconds as they arrive', async () => {
    const { written, word } = await answering()
    await waitFor(() => expect(written()?.answering).toBe('answer'))
    vi.useFakeTimers()
    try {
      word('Herons')
      await vi.advanceTimersByTimeAsync(10_000)
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(written()?.turns[1]?.parts[0]).toEqual({ kind: 'text', text: 'Herons' }))
  })
  test('has what a finished call changed written at once', async () => {
    const { model, one, written } = await answering()
    const part = {
      kind: 'tool',
      id: 'c',
      verb: 'edit_note',
      args: {},
      state: 'ok',
      change: { path: 'Birds.md', added: 2, removed: 1 },
    } as const
    model.parts[0] = part
    one.on({ type: 'part', turn: model.id, index: 0, part })
    await waitFor(() => expect(written()?.turns[1]?.parts[0]).toEqual(part))
  })
  test('reads back cut off, in the same thread, after a reload', async () => {
    const { written, word } = await answering()
    word('Herons stand')
    const { settleUp } = await import('../../../parting/src/api')
    settleUp()
    const { threadIn } = await import('../chat/thread-file')
    await waitFor(() =>
      expect(threadIn(written())?.turns[1]?.parts).toEqual([
        { kind: 'text', text: 'Herons stand' },
        { kind: 'notice', code: 'stopped', text: '' },
      ]),
    )
  })
  test('is read back with every word shown, though the disk took none since it began', async () => {
    const { one, written, word } = await answering()
    await waitFor(() => expect(written()?.answering).toBe('answer'))
    const { settleUp } = await import('../../../parting/src/api')
    refusing.write = true
    word('Herons stand')
    settleUp()
    await settled()
    expect(written()?.turns[1]?.parts).toEqual([])
    refusing.write = false
    const next = await restarted()
    const query = vi.spyOn(navigator.locks, 'query').mockResolvedValue({ held: [] })
    const locks = fakeLocks()
    const request = vi
      .spyOn(navigator.locks, 'request')
      .mockImplementation((...given: Parameters<LockManager['request']>) => locks.request(...given))
    expect((await next.readThread('work', one.thread.id))?.turns[1]?.parts).toEqual([
      { kind: 'text', text: 'Herons stand' },
      { kind: 'notice', code: 'stopped', text: '' },
    ])
    query.mockRestore()
    request.mockRestore()
    word('Herons stand still')
    settleUp()
    await waitFor(() => expect(written()?.turns).toEqual(one.thread.turns))
    await settled()
    expect(
      Object.keys(localStorage).filter((name) => name.startsWith('orden:') && name.includes(one.thread.id)),
    ).toEqual([])
  })
  test('is written with the thread’s own mode and model, not a one-shot send’s, and a mode chosen meanwhile stays', async () => {
    const chat = await opened()
    const { newThread } = await import('../chat/threads')
    const thread = newThread('work', 'p', 'm', 'auto', 'approve')
    const model: Turn = { id: 'answer', role: 'model', at: 2, parts: [] }
    const engaged: (() => void)[] = []
    engine.send.mockImplementation(
      (one: Thread, draft: Draft, on: (event: EngineEvent) => void) =>
        new Promise<void>((resolve) => {
          const you: Turn = { id: 'message', role: 'you', at: 1, parts: [], draft }
          one.turns.push(you, model)
          on({ type: 'turn', turn: you })
          on({ type: 'turn', turn: model })
          engaged.push(resolve)
        }),
    )
    chat.adopt(thread, true)
    const ended = chat.turn(thread, 'Review this', { mode: 'auto', model: 'other', effort: 'high' })
    await waitFor(() => expect(engaged).toHaveLength(1))
    await waitFor(() => {
      expect(onDisk(thread.id)?.turns).toHaveLength(2)
      expect(onDisk(thread.id)).toMatchObject({ mode: 'approve', model: 'm', effort: 'auto' })
    })
    expect(thread).toMatchObject({ mode: 'auto', model: 'other', effort: 'high' })
    chat.setMode('full')
    await waitFor(() => expect(onDisk(thread.id)).toMatchObject({ mode: 'full', model: 'm' }))
    engaged[0]?.()
    await ended
    expect(thread).toMatchObject({ mode: 'full', model: 'm', effort: 'auto' })
    expect(thread).not.toHaveProperty('own')
  })
  test('is written again while nothing arrives, so another window knows it is alive', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      const { one, written } = await answering()
      await waitFor(() => expect(written()?.answering).toBe('answer'))
      const first = written() as Thread & { answeringAt: number }
      await vi.advanceTimersByTimeAsync(60_000)
      await waitFor(() => {
        const now = written() as Thread & { answeringAt: number }
        expect(now.answeringAt).toBeGreaterThan(first.answeringAt)
      })
      one.end()
    } finally {
      vi.useRealTimers()
    }
  })
  test('a send behind an answer in another window waits, and starts from what the file holds', async () => {
    const chat = await launched()
    chat.here('work')
    const { keepThread, newThread, readThread } = await import('../chat/threads')
    const thread = newThread('work', 'p', 'm')
    thread.turns = [
      { id: 'y', role: 'you', at: 1, parts: [], draft: { text: 'Hi', attachments: [] } },
      { id: 'm', role: 'model', at: 2, parts: [{ kind: 'text', text: 'stale' }] },
    ]
    await keepThread(thread)
    const shelf = kept.get('work')
    const stored = shelf?.get(thread.id)
    if (!shelf || !stored) throw new Error('not kept')
    const body = JSON.parse(stored.body) as { turns: Turn[] }
    shelf.set(thread.id, {
      ...stored,
      body: JSON.stringify({ ...body, answering: 'm', answeringAt: Date.now() }),
    })
    const answered = await new Promise<() => void>((held) => {
      void navigator.locks.request(`orden-ai-answer:${thread.id}`, () => new Promise<void>((done) => held(done)))
    })
    onTestFinished(answered)
    await takenElsewhere(thread.id)
    chat.adopt(thread, true)
    engine.send.mockClear()
    chat.send('Next')
    await settled()
    expect(engine.send).not.toHaveBeenCalled()
    body.turns[1] = { id: 'm', role: 'model', at: 2, parts: [{ kind: 'text', text: 'whole' }] }
    shelf.set(thread.id, { ...stored, body: JSON.stringify(body) })
    answered()
    await waitFor(() => expect(engine.send).toHaveBeenCalled())
    const live = (await readThread('work', thread.id))?.turns ?? []
    expect(JSON.stringify(live)).toContain('whole')
    expect(JSON.stringify(live)).not.toContain('stale')
  })
  test('started in two windows at once is answered in one, and the other asks after it', async () => {
    type Granted = (lock: { name: string } | null) => unknown
    const held = new Map<string, (() => void)[]>()
    const locks = {
      request: async (name: string, options: { ifAvailable?: boolean } | Granted, given?: Granted) => {
        const callback = typeof options === 'function' ? options : given
        const ifAvailable = typeof options === 'function' ? false : !!options.ifAvailable
        if (!callback) throw new Error('no callback')
        await Promise.resolve()
        const waiting = held.get(name)
        if (waiting && ifAvailable) return callback(null)
        if (waiting) await new Promise<void>((free) => waiting.push(free))
        held.set(name, held.get(name) ?? [])
        try {
          return await callback({ name })
        } finally {
          const next = held.get(name)?.shift()
          if (next) next()
          else held.delete(name)
        }
      },
    }
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    try {
      const { keepThread, newThread } = await import('../chat/threads')
      const thread = newThread('work', 'p', 'm')
      thread.turns = [
        { id: 'y', role: 'you', at: 1, parts: [], draft: { text: 'Hi', attachments: [] } },
        { id: 'm', role: 'model', at: 2, parts: [{ kind: 'text', text: 'Hello' }] },
      ]
      await keepThread(thread)
      const ends: (() => void)[] = []
      engine.send.mockReset()
      engine.send.mockImplementation(
        (asked: Thread, draft: Draft, on: (event: EngineEvent) => void) =>
          new Promise<void>((resolve) => {
            const at = asked.turns.length
            const you: Turn = { id: `you-${at}`, role: 'you', at: 3, parts: [], draft }
            const model: Turn = { id: `model-${at}`, role: 'model', at: 4, parts: [] }
            asked.turns.push(you, model)
            on({ type: 'turn', turn: you })
            on({ type: 'turn', turn: model })
            ends.push(() => {
              on({ type: 'done', stop: 'end' })
              resolve()
            })
          }),
      )
      const one = await launched()
      one.know(['work'])
      await one.openThread(thread.id, false)
      const two = await launched()
      two.know(['work'])
      await two.openThread(thread.id, false)
      one.send('From the first window')
      two.send('From the second window')
      await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
      await waitFor(() => expect([...held.values()].flat()).toHaveLength(1))
      expect(two.running).toEqual([])
      expect(engine.send).toHaveBeenCalledTimes(1)
      await two.saw(thread.id)
      expect(toldOthers('thread-fields').map((one) => Object.keys((one.what as { fields: object }).fields))).toEqual([
        ['seen'],
      ])
      ends.shift()?.()
      await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
      const second = engine.send.mock.calls[1]
      expect(second?.[1].text).toContain('From the second window')
      expect(second?.[0].turns.slice(0, 4).map((turn) => turn.id)).toEqual(['y', 'm', 'you-2', 'model-2'])
      ends.shift()?.()
    } finally {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
    }
  })
  test('written in another window draws again only the turns that changed', async () => {
    const chat = await launched()
    chat.here('work')
    const { keepThread, newThread, readThread } = await import('../chat/threads')
    const thread = newThread('work', 'p', 'm')
    thread.turns = [
      { id: 'y', role: 'you', at: 1, parts: [], draft: { text: 'Hi', attachments: [] } },
      { id: 'm', role: 'model', at: 2, parts: [{ kind: 'text', text: 'Hello' }] },
      { id: 'y2', role: 'you', at: 3, parts: [], draft: { text: 'More', attachments: [] } },
      { id: 'm2', role: 'model', at: 4, parts: [{ kind: 'text', text: 'Some' }] },
    ]
    await keepThread(thread)
    chat.adopt(thread, true)
    const before = chat.turns
    const theirs = structuredClone(await readThread('work', thread.id))
    if (!theirs) throw new Error('no thread')
    theirs.turns[3] = {
      id: 'm2',
      role: 'model',
      at: 4,
      parts: [{ kind: 'text', text: 'Some more' }],
    }
    await settled()
    kept.get('work')?.set(thread.id, { head: {}, body: JSON.stringify(theirs) })
    chat.heardWritten(thread.id)
    await waitFor(() => expect(chat.turns[3]?.parts).toEqual([{ kind: 'text', text: 'Some more' }]))
    expect(chat.turns.slice(0, 3)).toEqual(before.slice(0, 3))
    chat.turns.slice(0, 3).forEach((turn, at) => expect(turn).toBe(before[at]))
  })
  test('in another window is not asked again from this one', async () => {
    const chat = await launched()
    chat.here('work')
    const { newThread } = await import('../chat/threads')
    const thread = newThread('work', 'p', 'm')
    thread.turns = [
      { id: 'y', role: 'you', at: 1, parts: [], draft: { text: 'Hi', attachments: [] } },
      { id: 'm', role: 'model', at: 2, parts: [] },
    ]
    await takenElsewhere(thread.id)
    engine.send.mockClear()
    chat.retry(undefined, thread)
    expect(engine.send).not.toHaveBeenCalled()
    expect(thread.turns).toHaveLength(2)
  })
  test('is written without the mark once it has ended', async () => {
    const { model, one, written } = await answering()
    one.on({ type: 'done', stop: 'end' })
    one.end()
    await waitFor(() => {
      expect(written()?.answering).toBeUndefined()
      expect(written()?.turns[1]?.id).toBe(model.id)
    })
  })
})
describe('a chat shows it is at work until its answer ends (lxorb/orden-issues#1743)', () => {
  const tool = (state: 'running' | 'asking' | 'ok'): Part => ({ kind: 'tool', id: 't', verb: 'edit', args: {}, state })
  test('before the first word, in tools, between them and in silence, but not while it asks the reader', async () => {
    const chat = await opened()
    let part: (one: Part) => void = () => undefined
    let end: () => void = () => undefined
    engine.send.mockImplementation((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      const turn: Turn = { id: 'm', role: 'model', at: 1, parts: [] }
      thread.turns.push({ id: 'y', role: 'you', at: 1, parts: [], draft }, turn)
      part = (one) => {
        turn.parts[one.kind === 'tool' ? 1 : 0] = one
        on({ type: 'part', turn: turn.id, index: 0, part: one })
      }
      return new Promise((resolve) => {
        end = () => {
          on({ type: 'done', stop: 'end' })
          resolve()
        }
      })
    })
    chat.send('Hi')
    const id = String(chat.thread?.id)
    expect(chat.working(id)).toBe(true)
    await waitFor(() => expect(engine.send).toHaveBeenCalled())
    const seen = [{ kind: 'text', text: 'A short update.' } as const, tool('running'), tool('ok'), tool('asking')].map(
      (one) => (part(one), chat.working(id)),
    )
    expect(seen).toEqual([true, true, true, false])
    part(tool('running'))
    expect(chat.working(id)).toBe(true)
    end()
    await waitFor(() => expect(chat.working(id)).toBe(false))
  })
  test('while a helper works on what the chat will say, not for a loop between its turns', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    const tasks = await tasksHere()
    const add = (kind: 'research' | 'loop') => tasks.add({ thread: id, kind, label: '', stop: () => undefined })
    add('loop')
    expect(chat.working(id)).toBe(false)
    expect(chat.stoppable).toBe(false)
    const helper = add('research')
    expect(chat.working(id)).toBe(true)
    expect(chat.stoppable).toBe(true)
    tasks.done(helper.id)
    expect(chat.working(id)).toBe(false)
  })
  test('of a loop between its turns, is the one the loop goes on in once it is opened again', async () => {
    const chat = await asked()
    const worked = chat.thread
    const tasks = await tasksHere()
    const { onceKept } = await import('../chat/threads')
    tasks.add({ thread: String(worked?.id), kind: 'loop', label: '', stop: () => undefined })
    chat.newThread()
    await waitFor(() => expect(onceKept(String(worked?.id), () => undefined)).toBe(false))
    await chat.openThread(String(worked?.id))
    expect(chat.thread).toBe(worked)
  })
  test('while another window answers it, and no longer once that window is gone', async () => {
    const chat = await launched()
    const { keepThread, newThread } = await import('../chat/threads')
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'm', role: 'model', at: 2, parts: [{ kind: 'text', text: 'half' }] }]
    await keepThread(thread)
    vi.useFakeTimers()
    await takenElsewhere(thread.id)
    chat.adopt(thread, true)
    expect(chat.working(thread.id)).toBe(true)
    await vi.advanceTimersByTimeAsync(31_000)
    expect(chat.working(thread.id)).toBe(false)
  })
  const answeredByB = async () => {
    const { keepThread, newThread } = await import('../chat/threads')
    const thread = newThread('work', 'p', 'm')
    thread.turns = [{ id: 'm', role: 'model', at: 2, parts: [{ kind: 'text', text: 'half' }] }]
    await keepThread(thread)
    const shelf = kept.get('work')
    const stored = shelf?.get(thread.id)
    if (!shelf || !stored) throw new Error('not kept')
    const body = { ...JSON.parse(stored.body), answering: 'm', answeringAt: Date.now() }
    shelf.set(thread.id, { ...stored, body: JSON.stringify(body) })
    return thread
  }
  const withLocks = (locks: object) => {
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    onTestFinished(() => {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
    })
  }
  test('while another window answers it, until soon after that window is stuck (lxorb/orden-issues#2074)', async () => {
    type Granted = (lock: { name: string } | null) => unknown
    const held = new Map<string, string>()
    const waiting: (() => void)[] = []
    withLocks({
      query: () => Promise.resolve({ held: [...held].map(([name, clientId]) => ({ name, clientId })), pending: [] }),
      request: async (name: string, options: { ifAvailable?: boolean; steal?: boolean } | Granted, given?: Granted) => {
        const callback = typeof options === 'function' ? options : given
        const how = typeof options === 'function' ? {} : options
        if (!callback) throw new Error('no callback')
        if (held.has(name) && how.ifAvailable) return callback(null)
        while (held.has(name) && !how.steal) await new Promise<void>((go) => waiting.push(go))
        held.set(name, 'window-a')
        try {
          return await callback({ name })
        } finally {
          held.delete(name)
          for (const go of waiting.splice(0)) go()
        }
      },
    })
    const chat = await launched()
    const thread = await answeredByB()
    held.set(`orden-ai-answer:${thread.id}`, 'window-b')
    vi.useFakeTimers()
    await takenElsewhere(thread.id)
    chat.adopt(thread, true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(chat.working(thread.id)).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(chat.working(thread.id)).toBe(false)
  })
  test('while another window answers it, in a window without working locks, is read again only now and then', async () => {
    const chat = await launched()
    const thread = await answeredByB()
    withLocks({ request: () => Promise.reject(new Error('no')), query: () => Promise.reject(new Error('no')) })
    vi.useFakeTimers()
    reads.count = 0
    reads.limit = 20
    onTestFinished(() => {
      reads.limit = Infinity
    })
    await takenElsewhere(thread.id)
    chat.adopt(thread, true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(chat.working(thread.id)).toBe(true)
    expect(reads.count).toBeLessThanOrEqual(4)
  })
})
describe('where a chat stands', () => {
  beforeEach(() => {
    engine.send.mockReset()
    ticking.asked.length = 0
  })
  const around = { front: null, selection: '' }
  const answers = (stop: 'end' | 'stopped') =>
    engine.send.mockImplementation((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      const turn = { id: crypto.randomUUID(), role: 'model' as const, at: 1, parts: [] }
      thread.turns.push({ id: crypto.randomUUID(), role: 'you', at: 1, parts: [], draft })
      thread.turns.push(turn)
      on({ type: 'done', stop })
      return Promise.resolve()
    })
  test('done once an answer runs to its end, and written down so', async () => {
    answers('end')
    const chat = await opened()
    chat.text = 'hello'
    chat.submit(around)
    const id = String(chat.thread?.id)
    await waitFor(() => expect(chat.states.get(id)).toBe('done'))
    expect(chat.thread?.state).toBe('done')
  })
  test('an error where the answer failed, waiting while it waits on the plan', async () => {
    const chat = await opened()
    engine.send.mockImplementation((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      answerTurns(thread, draft, on)
      on({ type: 'limit', limit: { state: 'reached', until, untilWords: null } })
      on({ type: 'done', stop: 'error', error: 'At its limit' })
      return Promise.resolve()
    })
    chat.text = 'go on'
    chat.submit(around)
    const id = String(chat.thread?.id)
    await waitFor(() => expect(chat.states.get(id)).toBe('error'))
    chat.waitForReset(true)
    expect(chat.states.get(id)).toBe('waiting')
    chat.waitForReset(false)
    expect(chat.states.get(id)).toBe('error')
  })
  test.each(['end', 'error'] as const)('as its last answer ended, whatever it waited for since: %s', async (stop) => {
    const chat = await opened()
    const tasks = await tasksHere()
    engine.send.mockImplementation((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      answerTurns(thread, draft, on)
      if (stop === 'error') on({ type: 'limit', limit: { state: 'reached', until, untilWords: null } })
      on(stop === 'error' ? { type: 'done', stop, error: 'At its limit' } : { type: 'done', stop })
      return Promise.resolve()
    })
    chat.text = 'go on'
    chat.submit(around)
    const id = String(chat.thread?.id)
    const ended = stop === 'error' ? 'error' : 'done'
    await waitFor(() => expect(chat.states.get(id)).toBe(ended))
    if (stop === 'error') chat.waitForReset(true)
    else tasks.add({ thread: id, kind: 'loop', label: 'keep on', stop: () => undefined })
    await chat.pin(id)
    expect(chat.states.get(id)).toBe('waiting')
    fromWindowB('thread-written', { id })
    await settled()
    if (stop === 'error') chat.waitForReset(false)
    else tasks.stop(id)
    await settled()
    expect(chat.states.get(id)).toBe(ended)
    expect(onDisk(id)).toMatchObject({ state: ended })
  })
  test('interrupted where it was stopped short', async () => {
    answers('stopped')
    const chat = await opened()
    chat.text = 'hello'
    chat.submit(around)
    const id = String(chat.thread?.id)
    await waitFor(() => expect(chat.states.get(id)).toBe('interrupted'))
  })
  test('pinned to the top, and kept so', async () => {
    const plan = await had('work', 'Plan', 1_000)
    const chat = await opened()
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    await chat.pin(plan.id)
    expect(chat.heads[0]?.pinned).toBeGreaterThan(0)
    const again = await opened()
    await waitFor(() => expect(again.heads[0]?.pinned).toBeGreaterThan(0))
    await again.pin(plan.id, false)
    expect(again.heads[0]?.pinned).toBeUndefined()
  })
})
describe('switching a chat to another model', () => {
  beforeEach(() => {
    ticking.asked.length = 0
    ticking.answer = { id: 'switch', ticked: false }
  })
  async function long() {
    const chat = await opened()
    const thread = chat.ensure()
    thread.usage = { ...thread.usage, input: 50_000, output: 1_000 }
    return { chat, thread }
  }
  test('lets the old provider’s session go at once on another provider, and keeps it on another model', async () => {
    const chat = await opened()
    const thread = chat.ensure()
    engine.release.mockClear()
    await chat.chooseModel('p', 'other')
    expect(engine.release).not.toHaveBeenCalled()
    await chat.chooseModel('q', 'theirs')
    await waitFor(() => expect(engine.release.mock.calls.map(([one]) => one.id)).toEqual([thread.id]))
    expect(thread.provider).toBe('q')
  })
  test('asks first on a long chat, and switches on yes', async () => {
    const { chat, thread } = await long()
    await chat.chooseModel('p', 'other')
    expect(ticking.asked).toHaveLength(1)
    expect(thread.model).toBe('other')
  })
  test('asks no more once told not to', async () => {
    const { chat } = await long()
    ticking.answer = { id: 'switch', ticked: true }
    await chat.chooseModel('p', 'other')
    await chat.chooseModel('p', 'third')
    expect(ticking.asked).toHaveLength(1)
  })
  test('asks first by /model, and switches nothing on no', async () => {
    const { chat, thread } = await long()
    chat.known.by = { p: [{ id: 'other', name: 'Other' } as never] }
    ticking.answer = { id: 'cancel', ticked: false }
    expect(chat.modelNamed('other')).toBe(true)
    await waitFor(() => expect(ticking.asked).toHaveLength(1))
    expect(thread.model).toBe('m')
  })
  test('asks first by Ask again with another model, and asks nothing again on no', async () => {
    const { chat, thread } = await long()
    thread.turns = [
      { id: 'u', role: 'you', at: 1, parts: [], draft: { text: 'go', attachments: [] } },
      { id: 'a', role: 'model', at: 1, parts: [] },
    ]
    engine.send.mockClear()
    ticking.answer = { id: 'cancel', ticked: false }
    chat.retry({ provider: 'p', id: 'other' })
    await waitFor(() => expect(ticking.asked).toHaveLength(1))
    await settled()
    expect(thread.model).toBe('m')
    expect(engine.send).not.toHaveBeenCalled()
  })
  test('and asks again with the new model once the switch is taken', async () => {
    const { chat, thread } = await long()
    thread.turns = [
      { id: 'u', role: 'you', at: 1, parts: [], draft: { text: 'go', attachments: [] } },
      { id: 'a', role: 'model', at: 1, parts: [] },
    ]
    engine.send.mockClear()
    chat.retry({ provider: 'p', id: 'other' })
    await waitFor(() => expect(engine.send).toHaveBeenCalled())
    expect(thread.model).toBe('other')
  })
  test('and never on a short one', async () => {
    const chat = await opened()
    chat.ensure()
    await chat.chooseModel('p', 'other')
    expect(ticking.asked).toEqual([])
    expect(chat.thread?.model).toBe('other')
  })
})
describe('where a chat stands', () => {
  beforeEach(() => {
    engine.send.mockReset()
  })
  async function answering() {
    const chat = await opened()
    let tell: (part: Part, index: number) => void = () => undefined
    let finish: () => void = () => undefined
    engine.send.mockImplementationOnce(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void) =>
        new Promise<void>((resolve) => {
          const turn: Turn = { id: 'answer', role: 'model', at: 1, parts: [] }
          thread.turns.push({ id: 'asked', role: 'you', at: 1, parts: [], draft }, turn)
          on({ type: 'turn', turn })
          tell = (part, index) => {
            turn.parts[index] = part
            on({ type: 'part', turn: turn.id, index, part })
          }
          finish = resolve
        }),
    )
    chat.text = 'go on'
    chat.submit({ front: null, selection: '' })
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    return { chat, tell: (part: Part, index: number) => tell(part, index), end: () => finish() }
  }
  const call = (id: string, state: 'asking' | 'ok' | 'running'): Part => ({
    kind: 'tool',
    id,
    verb: 'write',
    args: {},
    state,
  })
  test('a call finishing beside one awaiting approval leaves it waiting on the reader', async () => {
    const { chat, tell, end } = await answering()
    const state = () => chat.states.get(String(chat.thread?.id))
    tell(call('one', 'running'), 0)
    tell(call('two', 'running'), 1)
    expect(state()).toBe('running')
    tell(call('one', 'asking'), 0)
    expect(state()).toBe('needs-input')
    tell(call('two', 'ok'), 1)
    expect(state()).toBe('needs-input')
    tell(call('one', 'ok'), 0)
    expect(state()).toBe('running')
    end()
  })
  async function working(more: Partial<Thread> = {}): Promise<Thread> {
    const { keepThread, newThread } = await import('../chat/threads')
    const thread = newThread('work', 'p', 'm')
    thread.title = 'Plan'
    thread.state = 'running'
    thread.turns = [{ id: 'u1', role: 'you', at: 1, parts: [] }]
    await keepThread(Object.assign(thread, more))
    return thread
  }
  test('a chat a relaunch found at work is interrupted, and at work again when asked', async () => {
    const thread = await working()
    const chat = await opened()
    await waitFor(() => expect(chat.every.map((one) => one.state)).toEqual(['interrupted']))
    await chat.openThread(thread.id, false)
    expect(chat.thread?.state).toBe('interrupted')
    let finish: () => void = () => undefined
    engine.send.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    chat.text = 'again'
    chat.submit({ front: null, selection: '' })
    await waitFor(() => expect(chat.every.map((one) => one.state)).toEqual(['running']))
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    finish()
    await waitFor(() => expect(chat.running).toEqual([]))
  })
  test('a goal a relaunch found under way is paused, since nothing works toward it', async () => {
    const goal = { condition: 'Inbox is empty', state: 'pursuing' as const, started: 1, turns: 2, tokens: 3 }
    const thread = await working({ goal: { ...goal, budget: { turns: 30 } } })
    const chat = await opened()
    await chat.openThread(thread.id, false)
    expect([chat.thread?.goal?.state, chat.head?.goal?.state]).toEqual(['paused', 'paused'])
  })
  test('a goal another window works toward is under way there, between two answers too, until that window is gone', async () => {
    const goal = { condition: 'Inbox is empty', state: 'pursuing' as const, started: 1, turns: 2, tokens: 3 }
    const thread = await working({ goal: { ...goal, budget: { turns: 30 } } })
    const over = await new Promise<() => void>((held) => {
      void navigator.locks.request(`orden-ai-goal:${thread.id}`, () => new Promise<void>((done) => held(done)))
    })
    onTestFinished(over)
    const chat = await opened()
    await chat.openThread(thread.id, false)
    expect(chat.thread?.goal?.state).toBe('pursuing')
    over()
    await waitFor(() => expect(chat.thread?.goal?.state).toBe('paused'))
    const { count } = reads
    chat.heardWritten(thread.id)
    await waitFor(() => expect(reads.count).toBeGreaterThan(count))
    await settled()
    expect(chat.thread?.goal?.state).toBe('paused')
  })
  test('a chat another window is answering in is at work, not interrupted', async () => {
    const thread = await working({ answering: 'a1' })
    const over = await new Promise<() => void>((held) => {
      void navigator.locks.request(`orden-ai-answer:${thread.id}`, () => new Promise<void>((done) => held(done)))
    })
    onTestFinished(over)
    const chat = await opened()
    await waitFor(() => expect(chat.every.find((one) => one.id === thread.id)?.state).toBe('running'))
  })
  test('so is one of those in hand here, opened or asked after', async () => {
    const { claimAnswer } = await import('../chat/claims')
    const thread = await working({ answering: 'a1' })
    const claim = await claimAnswer(thread.id)
    onTestFinished(() => claim?.release())
    const chat = await opened()
    await waitFor(() => expect(chat.every.map((one) => one.id)).toEqual([thread.id]))
    await chat.openThread(thread.id, false)
    expect(chat.every.find((one) => one.id === thread.id)?.state).toBe('running')
    chat.showThreads()
    await settled()
    expect(chat.every.find((one) => one.id === thread.id)?.state).toBe('running')
  })
})
describe('a chat in the list the moment it changes (#1111)', () => {
  function holding() {
    let answer: () => void = () => undefined
    engine.send.mockImplementationOnce((thread: Thread, draft: Draft, on) => {
      const turn = { id: crypto.randomUUID(), role: 'you' as const, at: 1, parts: [], draft }
      thread.turns.push(turn)
      on({ type: 'turn', turn })
      return new Promise<void>((done) => {
        answer = done
      })
    })
    return () => answer()
  }
  test('is there at once when it is made and left with Back, the answer still to come', async () => {
    const chat = await opened()
    await waitFor(() => expect(chat.head).not.toBeNull())
    const answer = holding()
    chat.text = 'plan the week'
    chat.submit({ front: null, selection: '' })
    const id = chat.thread?.id ?? ''
    await waitFor(() => expect(chat.head?.kept).toBe(true))
    chat.newThread()
    expect(chat.heads.map((one) => one.id)).toEqual([id])
    chat.showThreads()
    await settled()
    expect(chat.heads.map((one) => one.id)).toEqual([id])
    answer()
    await waitFor(() => expect(chat.running).toEqual([]))
    expect(chat.heads.map((one) => one.id)).toEqual([id])
  })
  test('is there at once while its first message is still gathered', async () => {
    const chat = await opened()
    let open: () => void = () => undefined
    gathering.gate = new Promise((done) => {
      open = done
    })
    chat.text = 'plan the week'
    chat.submit({ front: null, selection: '' })
    expect(chat.heads.map((one) => one.id)).toEqual([chat.thread?.id])
    open()
    await waitFor(() => expect(chat.running).toEqual([]))
  })
  test('stays there while its first message waits, stopped before it was sent, and only so long (lxorb/orden-issues#3081)', async () => {
    const chat = await opened()
    let open: () => void = () => undefined
    gathering.gate = new Promise((done) => {
      open = done
    })
    onTestFinished(() => open())
    chat.text = 'plan the week'
    chat.submit({ front: null, selection: '' })
    const id = chat.thread?.id ?? ''
    chat.stop()
    await waitFor(() => expect(chat.running).toEqual([]))
    expect(chat.heads.map((one) => one.id)).toEqual([id])
    chat.newThread()
    chat.showThreads()
    await settled()
    expect(chat.heads.map((one) => one.id)).toEqual([id])
    await chat.openThread(id)
    expect(chat.queue.map((one) => one.text)).toEqual(['plan the week'])
    chat.unqueue(chat.queue[0]?.id ?? '')
    expect(chat.heads).toEqual([])
  })
  test('started from elsewhere is there at once', async () => {
    const chat = await opened(['work', 'home'])
    const aside = chat.startAside('home', 'Book the dentist', 'auto', 'Do this task')
    expect(chat.heads.map((one) => one.title)).toEqual(['Book the dentist'])
    await aside
  })
  test('renamed, pinned, archived, brought back and deleted, is so in the list at once', async () => {
    const garden = await had('home', 'Garden', 1_000)
    const plan = await had('work', 'Plan', 2_000)
    const chat = await opened(['work', 'home'])
    await waitFor(() => expect(chat.heads).toHaveLength(2))
    const line = (id: string) => chat.heads.find((one) => one.id === id)
    await chat.rename('Allotment', garden.id)
    expect(line(garden.id)?.title).toBe('Allotment')
    chat.showThreads()
    await chat.pin(plan.id)
    await settled()
    expect(line(plan.id)?.pinned).toBeGreaterThan(0)
    void chat.archive(garden.id)
    await waitFor(() => expect(line(garden.id)?.archived).toBe(true))
    void chat.archive(garden.id, false)
    await waitFor(() => expect(chat.states.get(garden.id)).toBe('done'))
    const removing = chat.remove(plan.id)
    await waitFor(() => expect(line(plan.id)).toBeUndefined())
    await removing
    expect(line(plan.id)).toBeUndefined()
  })
})
describe('a chat started outside the panel', () => {
  beforeEach(() => {
    place.activeSpaceId = 'work'
  })
  test('is a chat like one typed into the panel: its engine, its provider, what was in front', async () => {
    engine.send.mockClear()
    const chat = await opened(['work', 'home'])
    const front = { path: 'Plan.md', name: 'Plan', text: 'ship on Friday' }
    const { thread, ended } = chat.startHere('When do we ship?', [], {
      front,
      selection: '',
      picked: null,
    })
    await ended
    const [sent, draft] = engine.send.mock.calls[0] ?? []
    expect(sent).toBe(thread)
    expect([thread.space, thread.provider, thread.model]).toEqual(['work', 'p', 'm'])
    expect(draft?.text).toBe('When do we ship?')
    expect(draft?.attachments.map((one) => one.text)).toContain('ship on Friday')
    expect(kept.get('work')?.has(thread.id)).toBe(true)
  })
  test('is in the list at once, and the chat open in the panel stays open', async () => {
    const chat = await opened()
    await waitFor(() => expect(chat.head).not.toBeNull())
    const open = chat.thread
    let gate: () => void = () => undefined
    gathering.gate = new Promise((done) => {
      gate = done
    })
    const { thread, ended } = chat.startHere('When do we ship?', [], {
      front: null,
      selection: '',
      picked: null,
    })
    expect(chat.heads.map((one) => one.id)).toEqual([thread.id])
    expect(chat.thread).toBe(open)
    gate()
    await ended
    expect(chat.heads.map((one) => one.id)).toEqual([thread.id])
  })
  test('learns the spaces itself where the panel was never drawn', async () => {
    const chat = await launched()
    const { thread, ended } = chat.startHere('Hello', [], {
      front: null,
      selection: '',
      picked: null,
    })
    expect(thread.space).toBe('work')
    expect(chat.heads.map((one) => one.id)).toEqual([thread.id])
    await ended
  })
  test('is drawn where it is watched, and a follow-up goes on in it', async () => {
    const chat = await opened()
    const { thread, ended } = chat.startHere('First', [], {
      front: null,
      selection: '',
      picked: null,
    })
    chat.watch(thread)
    await ended
    await waitFor(() => expect(chat.watched[thread.id]?.length).toBe(2))
    await chat.sendIn(thread, 'Second', [], { front: null, selection: '', picked: null })
    await waitFor(() => expect(chat.watched[thread.id]?.length).toBe(4))
    expect(chat.watched[thread.id]?.[2]?.draft?.text).toBe('Second')
    chat.unwatch(thread)
    expect(chat.watched).toEqual({})
  })
  test('draws two watched chats at once, each as it goes on', async () => {
    const chat = await opened()
    const none = { front: null, selection: '', picked: null }
    const one = chat.startHere('One', [], none)
    const two = chat.startHere('Two', [], none)
    chat.watch(one.thread)
    chat.watch(two.thread)
    await Promise.all([one.ended, two.ended])
    await waitFor(() => expect(chat.watched[one.thread.id]?.length).toBe(2))
    await waitFor(() => expect(chat.watched[two.thread.id]?.length).toBe(2))
    chat.unwatch(one.thread)
    expect(Object.keys(chat.watched)).toEqual([two.thread.id])
    chat.unwatch(two.thread)
  })
})
describe('a running chat', () => {
  function running() {
    const signals: AbortSignal[] = []
    let release: () => void = () => undefined
    engine.send.mockImplementationOnce(
      (thread: Thread, draft: Draft, on: (event: EngineEvent) => void, signal?: AbortSignal) => {
        thread.turns.push({ id: 'u2', role: 'you', at: 2, parts: [], draft })
        thread.turns.push({ id: 'm2', role: 'model', at: 2, parts: [] })
        if (signal) signals.push(signal)
        return new Promise<void>((done) => {
          release = () => {
            on({ type: 'done', stop: 'end' })
            done()
          }
          signal?.addEventListener('abort', () => release())
        })
      },
    )
    return { signals, release: () => release() }
  }
  async function work(id: string) {
    const tasks = await tasksHere()
    const stopped: string[] = []
    for (const kind of ['loop', 'goal', 'fork'] as const) {
      tasks.add({ thread: id, kind, label: kind, stop: () => void stopped.push(kind) })
    }
    return stopped
  }
  test('is not compacted, nor branched from its last turn, nor edited, while it answers', async () => {
    const chat = await asked()
    const compact = vi.fn(() => Promise.resolve())
    ;(engine as unknown as { compact: unknown }).compact = compact
    const { release } = running()
    chat.send('go on')
    await waitFor(() => expect(chat.busy).toBe(true))
    const id = chat.thread?.id
    chat.compact()
    chat.branch()
    chat.startEdit('u1')
    await settled()
    expect(compact).not.toHaveBeenCalled()
    expect(chat.running).toEqual([id])
    expect(chat.thread?.id).toBe(id)
    expect(chat.editing).toBeNull()
    release()
  })
  test('archived, stops its answer, its loop, its goal and its helpers, and tells the other windows', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    const { signals } = running()
    chat.send('go on')
    await waitFor(() => expect(signals).toHaveLength(1))
    const stopped = await work(id)
    void chat.archive(id)
    await waitFor(() => expect(chat.thread?.id).not.toBe(id))
    await waitFor(() => expect(stopped.sort()).toEqual(['fork', 'goal', 'loop']))
    expect(signals[0]?.aborted).toBe(true)
    expect(toldOthers('thread-stopped')).toContainEqual(expect.objectContaining({ id }))
  })
  test('stopped, stops its loop and its goal too, and tells the other windows', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    const stopped = await work(id)
    chat.stop()
    await waitFor(() => expect(stopped.sort()).toEqual(['fork', 'goal', 'loop']))
    expect(toldOthers('thread-stopped')).toContainEqual(expect.objectContaining({ id }))
  })
  test('deleted, stops its answer, its loop and its goal', async () => {
    const chat = await asked(['work', 'home'])
    const id = String(chat.thread?.id)
    const { signals } = running()
    chat.send('go on')
    await waitFor(() => expect(signals).toHaveLength(1))
    const stopped = await work(id)
    await chat.remove(id)
    await waitFor(() => expect(stopped.sort()).toEqual(['fork', 'goal', 'loop']))
    expect(signals[0]?.aborted).toBe(true)
  })
  test('stopped in another window, stops here what it runs here, its helpers too, and tells nobody again', async () => {
    const chat = await asked()
    const id = String(chat.thread?.id)
    const { signals } = running()
    chat.send('go on')
    await waitFor(() => expect(signals).toHaveLength(1))
    const stopped = await work(id)
    const { helpers } = await import('../helpers/helpers.svelte')
    const helped: AbortSignal[] = []
    const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' } as const
    const started = await helpers.start(
      { parent: null, asking: id, space: 'work', prompt: 'Look', description: 'look', model: '', mode: 'approve' },
      {
        offered: () => Promise.resolve([{ provider, models: [] }]),
        run: (_thread, _text, signal) => {
          helped.push(signal)
          return new Promise(() => undefined)
        },
      },
    )
    if ('refused' in started) throw new Error(started.refused)
    expect(started.parent).toBe(id)
    const told = toldOthers('thread-stopped').length
    stoppedCalls.length = 0
    fromWindowB('thread-stopped', { id })
    await waitFor(() => expect(stopped.sort()).toEqual(['fork', 'goal', 'loop']))
    await waitFor(() => expect(helped[0]?.aborted).toBe(true))
    expect(signals[0]?.aborted).toBe(true)
    expect(toldOthers('thread-stopped')).toHaveLength(told)
    expect(stoppedCalls).not.toContain(id)
    expect(stoppedCalls).toEqual([started.id])
  })
  test.each(['stop', 'archive', 'delete'] as const)(
    'on %s, tells the crate to end the calls of the chat and of each helper under it, once each, and that a deleted chat is gone with its Always (lxorb/orden-issues#2188)',
    async (how) => {
      const chat = await asked(['work', 'home'])
      const id = String(chat.thread?.id)
      const { helpers } = await import('../helpers/helpers.svelte')
      const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' } as const
      const started = await helpers.start(
        { parent: null, asking: id, space: 'work', prompt: 'Look', description: 'look', model: '', mode: 'approve' },
        { offered: () => Promise.resolve([{ provider, models: [] }]), run: () => new Promise(() => undefined) },
      )
      if ('refused' in started) throw new Error(started.refused)
      stoppedCalls.length = 0
      goneCalls.length = 0
      engine.release.mockClear()
      if (how === 'stop') chat.stop()
      if (how === 'archive') void chat.archive(id)
      if (how === 'delete') await chat.remove(id)
      await waitFor(() => expect([...stoppedCalls].sort()).toEqual([id, started.id].sort()))
      expect(goneCalls).toEqual(how === 'delete' ? [id] : [])
      const released = () => engine.release.mock.calls.map(([one]) => one.id)
      if (how === 'stop') expect(released()).not.toContain(id)
      else await waitFor(() => expect(released()).toContain(id))
    },
  )
})
describe('a chat started outside the panel', () => {
  test('is an Approve chat, whatever mode a chat in the panel was last put in', async () => {
    const chat = await opened()
    await waitFor(() => expect(chat.head).not.toBeNull())
    chat.setMode('auto')
    const { thread, ended } = chat.startHere('What does this word mean?', [], {
      front: null,
      selection: '',
      picked: null,
    })
    await ended
    expect(thread.mode).toBe('approve')
    chat.newThread()
    expect(chat.thread?.mode).toBe('auto')
  })
})
describe('a chat whose provider changed under it', () => {
  test('is sent with a model that provider knows, not the one it had before', async () => {
    const chat = await asked()
    const thread = chat.thread
    if (!thread) throw new Error('no chat')
    thread.model = 'default'
    const listed = engine.models
    engine.models = () =>
      Promise.resolve([{ id: 'm', name: 'M', window: 1_000, efforts: ['auto'], images: false, fast: false }]) as never
    try {
      engine.send.mockClear()
      chat.send('go on')
      await waitFor(() => expect(engine.send).toHaveBeenCalled())
      expect(engine.send.mock.calls[0]?.[0].model).toBe('m')
    } finally {
      engine.models = listed
    }
  })
  test('is asked again with another provider through retryWith, its models listed or not', async () => {
    const chat = await asked()
    await waitFor(() => expect(chat.thread).not.toBeNull())
    chat.send('go on')
    await waitFor(() => expect(chat.busy).toBe(false))
    engine.send.mockClear()
    chat.retryWith('p')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    expect(engine.send.mock.calls[0]?.[0].provider).toBe('p')
  })
})
test('a message sent shows as waiting until the chat shows it, never as neither', async () => {
  const chat = await opened()
  const seen: string[] = []
  engine.send.mockImplementationOnce((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
    const turn: Turn = { id: crypto.randomUUID(), role: 'you', at: 1, parts: [], draft }
    thread.turns.push(turn)
    on({ type: 'turn', turn })
    const shown = chat.turns.some((one) => one.id === turn.id)
    seen.push(`${String(shown)} ${String(chat.pending[thread.id] !== undefined)}`)
    on({ type: 'done', stop: 'end' })
    return Promise.resolve()
  })
  chat.send('Herons?')
  await waitFor(() => expect(seen).toHaveLength(1))
  expect(seen).toEqual(['true false'])
  await waitFor(() => expect(chat.turns.some((one) => one.draft?.text === 'Herons?')).toBe(true))
  await waitFor(() => expect(Object.keys(chat.pending)).toEqual([]))
})
describe('a chat not written yet', () => {
  const nothing = { front: null, selection: '', picked: null }
  const says = (thread: Thread | null | undefined) => JSON.stringify(thread?.turns ?? [])
  const answers = (text: string) =>
    engine.send.mockImplementation((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      answerTurns(thread, draft, on)
      thread.turns.at(-1)?.parts.push({ kind: 'text', text })
      on({ type: 'done', stop: 'end' })
      return Promise.resolve()
    })
  function slowly(what: keyof typeof slow) {
    let go: () => void = () => undefined
    slow[what] = new Promise<void>((resolve) => (go = resolve))
    return () => {
      slow[what] = null
      go()
    }
  }
  async function quickly() {
    const chat = await opened()
    await waitFor(() => expect(chat.head).not.toBeNull())
    answers('Herons fish.')
    const { thread, ended } = chat.startHere('What do herons eat?', [], nothing)
    chat.watch(thread)
    return { chat, thread, ended, over: () => waitFor(() => expect(chat.running).not.toContain(thread.id)) }
  }
  test('opens, is listed, named and read as it is, and is let go of once written', async () => {
    const go = slowly('write')
    const { chat, thread, ended, over } = await quickly()
    await over()
    chat.unwatch(thread)
    await chat.openThread(thread.id)
    expect(chat.thread).toBe(thread)
    chat.newThread()
    expect(chat.heads.find((one) => one.id === thread.id)?.words).toContain('Herons fish.')
    await chat.rename('Herons', thread.id)
    const { latestThread } = await import('../chat/threads')
    expect(says(await latestThread('work', thread.id))).toContain('Herons fish.')
    go()
    await ended
    await waitFor(() => expect(chat.threadOf(thread.id)).toBeNull())
    expect(kept.get('work')?.get(thread.id)?.body).toContain('"title":"Herons"')
    await chat.openThread(thread.id)
    expect(says(chat.thread)).toContain('Herons fish.')
  })
  test('gone along with a message, it keeps what was changed in it and not kept yet', async () => {
    const { id, turns } = (await asked()).thread!
    await settled()
    const { draftOf } = await import('./gather')
    const { oneHere } = await import('../chat/threads')
    turns.length = 0
    const chip = { kind: 'thread', id, label: 'Plan', space: 'work' } as const
    const draft = await draftOf('what was it?', [chip], 'auto', null, '', place.spaces[0]!)
    expect(draft.attachments[0]?.text).toContain('old question')
    expect(oneHere(id)?.turns).toEqual([])
  })
  test('of the old ask panel stays there until the disk takes it', async () => {
    const turns = [{ role: 'you', text: 'What do herons eat?' }]
    const other = [{ role: 'you', text: 'When do egrets sleep?' }]
    localStorage.setItem('orden:ask', JSON.stringify({ spaces: { work: turns, home: other } }))
    refusing.write = true
    await opened()
    await settled()
    expect(localStorage.getItem('orden:ask')).toContain('herons')
    refusing.write = false
    const windows = await Promise.all([opened(['work', 'home']), opened(['work', 'home'])])
    for (const chat of windows)
      await waitFor(() =>
        expect(chat.heads.map((one) => one.title).sort()).toEqual(['What do herons eat?', 'When do egrets sleep?']),
      )
    expect(localStorage.getItem('orden:ask')).toBeNull()
  })
  test('of the old ask panel is not taken over again once it was continued', async () => {
    const old = JSON.stringify({ spaces: { work: [{ role: 'you', text: 'What do herons eat?' }] } })
    localStorage.setItem('orden:ask', old)
    const chat = await opened()
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    await chat.rename('Herons', chat.heads[0]?.id)
    await settled()
    localStorage.setItem('orden:ask', old)
    await opened()
    await waitFor(() => expect(localStorage.getItem('orden:ask')).toBeNull())
    expect(kept.get('work')?.get('ask-work')?.body).toContain('"title":"Herons"')
  })
  test('of the old ask panel is not written over a file that cannot be read', async () => {
    const old = JSON.stringify({ spaces: { work: [{ role: 'you', text: 'What do herons eat?' }] } })
    localStorage.setItem('orden:ask', old)
    kept.set('work', new Map([['ask-work', { head: null, body: '{"title":"Her' }]]))
    await opened()
    await waitFor(() => expect(readIds.filter((one) => one === 'ask-work').length).toBeGreaterThan(1))
    await settled()
    expect(kept.get('work')?.get('ask-work')?.body).toBe('{"title":"Her')
    expect(localStorage.getItem('orden:ask')).toBe(old)
  })
  test('deleted before anything was said in it gives way to one that can be asked in', async () => {
    const chat = await opened()
    const id = chat.thread?.id
    await chat.remove()
    expect(chat.thread?.id).not.toBe(id)
    engine.send.mockClear()
    chat.send('Hello')
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
  })
  test('is deleted for good', async () => {
    const go = slowly('write')
    const { chat, thread, ended, over } = await quickly()
    await over()
    chat.unwatch(thread)
    const removing = chat.remove(thread.id)
    go()
    await Promise.all([removing, ended])
    expect(kept.get('work')?.has(thread.id)).toBe(false)
    expect(chat.heads.map((one) => one.id)).not.toContain(thread.id)
    expect(chat.threadOf(thread.id)).toBeNull()
  })
  test('stays while the disk refuses it, and is written and let go of when the disk takes it', async () => {
    const { chat, thread, ended } = await quickly()
    refusing.write = true
    await ended
    chat.unwatch(thread)
    await chat.openThread(thread.id)
    expect(says(chat.thread)).toContain('Herons fish.')
    chat.newThread()
    chat.showThreads()
    await waitFor(() => expect(chat.heads.map((one) => one.id)).toContain(thread.id))
    expect(chat.threadOf(thread.id)).not.toBeNull()
    expect(kept.get('work')?.get(thread.id)?.body ?? '').not.toContain('Herons fish.')
    refusing.write = false
    const { writeOwed, written } = await import('../../../parting/src/api')
    writeOwed()
    await written()
    expect(kept.get('work')?.get(thread.id)?.body).toContain('Herons fish.')
    expect(chat.threadOf(thread.id)).toBeNull()
  })
  test('is written again by itself after the disk refused it', async () => {
    const { keepThread, newThread, owedThread } = await restarted()
    vi.useFakeTimers()
    const thread = newThread('work', 'p', 'm')
    refusing.write = true
    await expect(keepThread(thread)).rejects.toThrow('the disk is full')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(owedThread(thread.id)).toBe(thread)
    refusing.write = false
    await vi.advanceTimersByTimeAsync(120_000)
    expect(owedThread(thread.id)).toBeNull()
    expect(kept.get('work')?.has(thread.id)).toBe(true)
  })
  test('refused by the disk, stays beside what another window writes, older or newer, and is written with it', async () => {
    const chat = await asked()
    const thread = chat.thread!
    const older = kept.get('work')?.get(thread.id)
    refusing.write = true
    answers('Herons fish.')
    chat.send('What do herons eat?')
    await waitFor(() => expect(chat.busy).toBe(false))
    await waitFor(() => expect(says(chat.thread)).toContain('Herons fish.'))
    chat.send('And egrets?')
    await waitFor(() => expect(says(chat.thread)).toContain('And egrets?'))
    await waitFor(() => expect(chat.busy).toBe(false))
    fromWindowB('thread-written', { id: thread.id })
    await settled()
    expect(says(chat.thread)).toContain('Herons fish.')
    const newer = JSON.parse(older?.body ?? '') as Thread
    newer.turns.push({ id: 'b1', role: 'you', at: 9, parts: [], draft: { text: 'from B', attachments: [] } })
    kept.get('work')?.set(thread.id, { head: older?.head, body: JSON.stringify(newer) })
    fromWindowB('thread-written', { id: thread.id })
    await waitFor(() => expect(says(chat.thread)).toContain('from B'))
    await settled()
    refusing.write = false
    const { settleUp } = await import('../../../parting/src/api')
    settleUp()
    await waitFor(() => expect(onDisk(thread.id)?.turns.map((one) => one.id)).toEqual(chat.turns.map((one) => one.id)))
    expect(says(onDisk(thread.id))).toMatch(/from B.*What do herons eat\?.*Herons fish\..*And egrets\?/s)
    expect(chat.queue).toEqual([])
  })
  const steerable = () => {
    const answer = { end: (_error?: Error): void => undefined }
    let put: (turn: Turn) => void = () => undefined
    engine.send.mockImplementationOnce((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      put = (turn) => {
        thread.turns.push(turn)
        on({ type: 'turn', turn })
      }
      put({ id: crypto.randomUUID(), role: 'you', at: 1, parts: [], draft })
      put({ id: crypto.randomUUID(), role: 'model', at: 1, parts: [] })
      return new Promise<void>((resolve, reject) => {
        answer.end = (error) => (error ? reject(error) : resolve())
      })
    })
    engine.steer = vi.fn((_thread: Thread, text: string) => {
      put({ id: crypto.randomUUID(), role: 'you', at: 1, parts: [], steered: true, draft: { text, attachments: [] } })
      put({ id: crypto.randomUUID(), role: 'model', at: 1, parts: [] })
      return Promise.resolve(true)
    })
    return answer
  }
  const steered = async (chat: Awaited<ReturnType<typeof asked>>) => {
    await waitFor(() => expect(engine.send).toHaveBeenCalled())
    chat.text = 'and egrets?'
    chat.steer()
    await waitFor(() => expect(chat.steering[chat.thread!.id]).toEqual([]))
  }
  const waits = (chat: Awaited<ReturnType<typeof asked>>) => chat.queue.map((one) => one.text)
  test('gives back the words steered into it when another window takes the answer over', async () => {
    const had = Object.getOwnPropertyDescriptor(navigator, 'locks')
    const locks = fakeLocks()
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    onTestFinished(() => {
      if (had) Object.defineProperty(navigator, 'locks', had)
      else Reflect.deleteProperty(navigator, 'locks')
    })
    const chat = await asked()
    const answer = steerable()
    chat.send('What do herons eat?')
    await waitFor(() => expect(onDisk(chat.thread!.id)?.turns).toHaveLength(3))
    await waitFor(() => expect(chat.waiting()).toEqual([]))
    void locks.request(`orden-ai-answer:${chat.thread!.id}`, { steal: true }, () => new Promise(() => undefined))
    await steered(chat)
    await waitFor(() => expect(chat.answeredElsewhere).toBe(true))
    answer.end()
    await waitFor(() => expect(waits(chat)).toEqual(['and egrets?']))
  })
  test('sends next the words steered into an answer asked again that failed before it said anything', async () => {
    const chat = await asked(['work'], 'p', [
      { id: 'm1', role: 'model', at: 2, parts: [{ kind: 'text', text: 'Herons fish.' }] },
    ])
    const answer = steerable()
    answers('Egrets too.')
    chat.retry()
    await steered(chat)
    await settled()
    expect(chat.waiting().map((one) => one.text)).toEqual(['and egrets?'])
    answer.end(new Error('down'))
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(2))
    expect(engine.send.mock.calls[1]?.[1]).toMatchObject({ text: 'and egrets?' })
    expect(says(chat.thread)).toContain('Herons fish.')
    await waitFor(() => expect(chat.busy).toBe(false))
    await settled()
    expect(chat.waiting()).toEqual([])
    expect(engine.send).toHaveBeenCalledTimes(2)
  })
  test('whose delete was refused keeps the answer that ended meanwhile', async () => {
    const chat = await asked()
    const id = chat.thread!.id
    let refuse: () => void = () => undefined
    let end: () => void = () => undefined
    engine.send.mockImplementationOnce((thread: Thread, draft: Draft, on: (event: EngineEvent) => void) => {
      answerTurns(thread, draft, on)
      return new Promise<void>((resolve) => {
        end = () => {
          thread.turns.at(-1)?.parts.push({ kind: 'text', text: 'Herons fish.' })
          on({ type: 'done', stop: 'stopped' })
          resolve()
        }
      })
    })
    chat.send('What do herons eat?')
    await waitFor(() => expect(engine.send).toHaveBeenCalled())
    chat.newThread()
    refusing.delete = true
    refusing.after = new Promise<void>((resolve) => (refuse = resolve))
    const removing = chat.remove(id)
    end()
    await waitFor(() => expect(chat.running).not.toContain(id))
    await settled()
    refuse()
    await removing
    await waitFor(() => expect(kept.get('work')?.get(id)?.body).toContain('Herons fish.'))
    await chat.openThread(id)
    expect(says(chat.thread)).toContain('Herons fish.')
  })
  test('given its parent keeps what another window wrote in it', async () => {
    const chat = await asked()
    const { id } = chat.thread!
    await settled()
    const { head, body } = kept.get('work')!.get(id)!
    const newer = JSON.parse(body) as Thread
    newer.turns.push({ id: 'b1', role: 'you', at: 9, parts: [], draft: { text: 'from B', attachments: [] } })
    kept.get('work')?.set(id, { head, body: JSON.stringify(newer) })
    const above = { ...newer, id: 'above', title: 'Above', turns: [], helpers: [id] }
    kept.get('work')?.set('above', { head: { ...above, turns: undefined }, body: JSON.stringify(above) })
    const { findParents } = await import('../chat/threads')
    expect(await findParents('work')).toBe(1)
    await settled()
    expect(JSON.parse(kept.get('work')?.get(id)?.body ?? '')).toMatchObject({ parent: 'above' })
    expect(kept.get('work')?.get(id)?.body).toContain('from B')
  })
  test('in another window opens with what that window wrote while it was read here', async () => {
    const thread = await had('work', 'Herons', 1_000)
    const chat = await opened()
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    chat.newThread()
    await settled()
    const go = slowly('read')
    const opening = chat.openThread(thread.id)
    const body = JSON.parse(kept.get('work')?.get(thread.id)?.body ?? '') as Thread
    body.title = 'Herons and kestrels'
    await waitFor(() => expect(disk.held.size).toBe(1))
    const head = kept.get('work')?.get(thread.id)?.head
    kept.get('work')?.set(thread.id, { head, body: JSON.stringify(body) })
    fromWindowB('thread-written', { id: thread.id })
    go()
    await opening
    expect(chat.thread?.title).toBe('Herons and kestrels')
  })
  test('written in another window and being read here is sent on from what that window wrote', async () => {
    const chat = await asked()
    const { id } = chat.thread!
    await settled()
    const { head, body } = kept.get('work')!.get(id)!
    const newer = JSON.parse(body) as Thread
    newer.turns.push({ id: 'b1', role: 'model', at: 9, parts: [{ kind: 'text', text: 'from B' }] })
    kept.get('work')?.set(id, { head, body: JSON.stringify(newer) })
    answers('Herons fish.')
    const go = slowly('read')
    fromWindowB('thread-written', { id })
    chat.send('What do herons eat?')
    await waitFor(() => expect([disk.held.size > 0, chat.running]).toEqual([true, [id]]))
    go()
    await waitFor(() => expect(kept.get('work')?.get(id)?.body).toContain('Herons fish.'))
    expect(kept.get('work')?.get(id)?.body).toContain('from B')
    expect(engine.send).toHaveBeenCalledTimes(1)
  })
  test('is listed as it was let go of, not as a list read before that says', async () => {
    const chat = await asked()
    const { id } = chat.thread!
    await waitFor(() => expect(chat.heads.map((one) => one.title)).toEqual(['Plan']))
    const go = slowly('list')
    chat.showThreads()
    slow.list = null
    await chat.rename('Herons', id)
    chat.newThread()
    await waitFor(() => expect(chat.threadOf(id)).toBeNull())
    go()
    await settled()
    expect(chat.heads.find((one) => one.id === id)?.title).toBe('Herons')
  })
})

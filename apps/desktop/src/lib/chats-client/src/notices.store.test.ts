import type { Message } from '@orden/chats'
import { afterEach, describe, expect, test, vi } from 'vitest'

interface Up {
  id: string
  tag: string
  lead: string
}
const CHAT = `c_${'b'.repeat(32)}`
const world = vi.hoisted(() => {
  const heard = new Map<string, () => void>()
  const entry = { id: '', readSeq: 0, members: 3, space: '', name: 'thesis', notify: null, mutedUntil: null }
  const chats = {
    ready: false,
    me: 'user:ada',
    accountId: 'ada',
    list: [] as (typeof entry)[],
    entry: () => entry,
    members: () => Promise.resolve([{ who: 'user:lu', name: 'Lucile', role: 'write' }]),
    heard: vi.fn<(run: (chat: string, messages: object[]) => void) => void>(),
    watch: (run: () => void) => heard.set('drawn', run),
  }
  const hub = {
    leads: true,
    on: (type: string, run: () => void) => heard.set(type, run),
    opened: (run: () => void) => heard.set('opened', run),
  }
  const ends: ((how: string, user: string) => void)[] = []
  const nobody: (() => void)[] = []
  const slow: Promise<void>[] = []
  const who = null as string | null
  return { heard, chats, entry, hub, ends, nobody, slow, who, answer: {}, up: [] as Up[], made: 0 }
})
vi.mock('./store.svelte', () => ({ chats: world.chats }))
vi.mock('../../sync-client/src/api', () => ({ deviceActivity: () => ({ active: true }), hub: world.hub }))
vi.mock('./http', () => ({
  listReminders: () => Promise.resolve(world.answer),
}))
vi.mock('../../accounts/src/api', () => ({
  account: {
    get who() {
      return world.who
    },
    space: () => null,
    forgetWithSession: (run: (typeof world.ends)[number]) => world.ends.push(run),
    holdsNoAccount: (run: () => void) => world.nobody.push(run),
  },
}))
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  invoke: async (command: string, args: { notice: Up; name: string }) => {
    if (command === 'notice_show') {
      const { tag, lead } = args.notice
      await world.slow.pop()
      world.up = [...world.up.filter((one) => one.tag !== tag), { id: `n${world.made++}`, tag, lead }]
    }
    if (command === 'notice_clear') world.up = world.up.filter(({ id, tag }) => ![id, tag].includes(args.name))
    return command === 'notices_up' ? [...world.up] : null
  },
}))
async function page() {
  vi.resetModules()
  for (const held of [world.ends, world.nobody]) held.length = 0
  await import('./notices')
  await import('../../notice-ports')
  return import('../../notify/src/api')
}
afterEach(() => vi.useRealTimers())
test('the reminders are read again after a notice and a reconnect, and until that worked (lxorb/orden-issues#2867)', async () => {
  vi.useFakeTimers()
  await page()
  const { reminders } = await import('./view/reminders.svelte')
  const waits = (...ids: string[]) =>
    vi.waitFor(() => expect(reminders.waiting.map((one) => one.id)).toEqual(ids), { timeout: 30_000 })
  const holds = (...ids: string[]) => {
    const about = { chat: 'c_1', message: 'm', author: 'user:lu', seq: 1, line: 'x', sentAt: null }
    world.answer = { reminders: ids.map((id) => ({ id, ...about, at: Date.now() + 9e6 })) }
  }
  world.chats.ready = true
  world.heard.get('drawn')?.()
  await vi.advanceTimersByTimeAsync(100)
  holds('r1')
  await waits('r1')
  holds('r2')
  world.heard.get('chats')?.()
  await waits('r2')
  holds()
  world.heard.get('opened')?.()
  await waits()
  reminders.forget()
})
describe('a notification shown by a page that was loaded again since (lxorb/orden-issues#3212)', () => {
  const tags = () => world.up.map((one) => one.tag).sort()
  const shows = async (...expected: string[]) => vi.waitFor(() => expect(tags()).toEqual(expected))
  const wrote = (seq: number) => {
    const words = { body: 'The figures are in', files: [], mentions: [] }
    const message: Partial<Message> = { id: `m${seq}`, seq, at: 1, author: 'user:lu', ...words }
    world.chats.heard.mock.lastCall?.[0](CHAT, [message])
  }
  const readTo = (seq: number) => {
    world.entry.readSeq = seq
    world.heard.get('drawn')?.()
  }
  test('is taken back once its chat is read past it, and only then', async () => {
    await page()
    wrote(5)
    await shows(CHAT)
    const { takeBack } = await page()
    readTo(4)
    await takeBack(() => false)
    expect(tags()).toEqual([CHAT])
    readTo(5)
    await shows()
  })
  test('is taken back when its account signs out, with every other of that account and none besides', async () => {
    const { show } = await page()
    const chat = { to: 'chat', chat: CHAT, message: 'm1' } as const
    wrote(6)
    show({ title: 'Reminder', body: 'call', tag: 'r1', lead: { ...chat, as: 'ada' } })
    show({ title: 'Reminder', body: 'write', tag: 'r2', lead: { ...chat, as: 'bo' } })
    show({ title: 'Claude', body: 'Built', tag: 'a1', lead: { to: 'agent', agent: 'claude' } })
    await shows('a1', CHAT, 'r1', 'r2')
    await page()
    for (const run of world.ends) run('signed-out', 'ada')
    await shows('a1', 'r2')
    const { takeBack } = await page()
    world.who = 'guest:bo'
    for (const run of world.nobody) run()
    await takeBack(() => false)
    expect(tags()).toEqual(['a1', 'r2'])
    world.who = null
    for (const run of world.nobody) run()
    await shows('a1')
  })
})
test('a notification still on its way to the screen is taken back once it is there (lxorb/orden-issues#3212)', async () => {
  const { show, unshow } = await page()
  const lead = { to: 'chat', as: 'ada', chat: CHAT, message: 'm1' } as const
  const signOut = () => {
    for (const run of world.ends) run('signed-out', 'ada')
  }
  for (const takenBack of [signOut, () => unshow('late')]) {
    world.up = []
    const made = world.made
    let arrive: () => void = () => undefined
    world.slow.push(new Promise((done) => (arrive = done)))
    show({ title: 'Reminder', body: 'call', tag: 'late', lead })
    takenBack()
    arrive()
    await vi.waitFor(() => expect([world.made, world.up]).toEqual([made + 1, []]))
  }
})

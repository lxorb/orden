import { ulid, type Who } from '@orden/chats'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { MemoryCache } from './cache'
import { ChatEngine } from './engine'
import { Account, CHAT, random } from './test-account'
import { type Host, View } from './view.svelte'

const ME: Who = 'user:ana'
const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})
const alone: Host['live'] = () => Promise.resolve(null)
const nobody: Host['members'] = () => Promise.resolve([])
async function opened(account: Account, readSeq = 0, cache = new MemoryCache(), live = alone, members = nobody) {
  const engine = new ChatEngine(
    cache,
    account.remote(ME, () => true),
    () => ME,
  )
  stops.push(() => engine.stop())
  await engine.refresh()
  await engine.sync(CHAT)
  const host: Host = {
    engine,
    cache,
    me: () => ME,
    entry: () => null,
    live,
    members,
    scheduled: async () => [...account.scheduled.values()],
    profile: () => undefined,
    release: () => true,
    seen: (message) => message,
  }
  const view = new View(CHAT, host)
  view.lineAt = readSeq
  stops.push(() => view.close())
  await view.open()
  return { view, engine }
}
class SlowCache extends MemoryCache {
  gate: Promise<void> | null = null
  override async window(ask: Parameters<MemoryCache['window']>[0]) {
    const rows = await super.window(ask)
    await this.gate
    return rows
  }
}
class SlowAccount extends Account {
  gate: Promise<void> | null = null
  override remote(...asked: Parameters<Account['remote']>) {
    const remote = super.remote(...asked)
    const state: typeof remote.state = async (chat, before) => {
      const page = await remote.state(chat, before)
      if (before !== undefined) await this.gate
      return page
    }
    return { ...remote, state }
  }
}
function said(account: Account, count: number, who: Who = 'user:ben') {
  const next = random(count)
  for (let at = 0; at < count; at++) {
    const id = ulid(1000 + at, next)
    account.place(who, { kind: 'post', id, message: `m${id}`, body: `line ${String(at)}` })
  }
}
describe('a chat’s window', () => {
  test('opens with its messages though the device could not read them at first (lxorb/orden-issues#3030)', async () => {
    const account = new Account()
    said(account, 3)
    const cache = new MemoryCache()
    vi.spyOn(cache, 'window').mockRejectedValueOnce(new Error('disk busy'))
    const { view } = await opened(account, 0, cache)
    expect(view.messages.map((one) => one.body)).toEqual(['line 0', 'line 1', 'line 2'])
  })
  test('has its members though they could not be asked for at first (lxorb/orden-issues#3031)', async () => {
    const ben = { who: 'user:ben', name: 'Ben', role: 'read' } as const
    const members = vi.fn(() => Promise.resolve([ben])).mockResolvedValueOnce(null as never)
    const { view } = await opened(new Account(), 0, new MemoryCache(), alone, members)
    await vi.waitFor(() => expect(view.members).toEqual([ben]), 5000)
  })
  test('opens at the newest, and pages back to the first message', async () => {
    const account = new Account()
    said(account, 450)
    const { view } = await opened(account)
    expect(view.messages).toHaveLength(100)
    expect(view.messages.at(-1)?.body).toBe('line 449')
    expect(view.atEnd).toBe(true)
    await view.older()
    await view.older()
    expect(view.messages).toHaveLength(450)
    expect(view.messages[0]?.body).toBe('line 0')
    expect(view.atStart).toBe(true)
  })
  test('opens around the read place', async () => {
    const account = new Account()
    said(account, 300)
    const { view } = await opened(account, 120)
    const seqs = view.messages.map((one) => one.seq)
    expect(seqs).toContain(121)
    expect(view.atEnd).toBe(false)
    await view.newer()
    expect(view.messages.at(-1)?.seq).toBe(300)
  })
  test('lists what waits to be sent later from the moment it is written until it went, wherever one reads (lxorb/orden-issues#2606)', async () => {
    const account = new Account()
    said(account, 300)
    const { view, engine } = await opened(account, 120)
    const postOf = (message: string) => ({ kind: 'post', id: `e${message}`, message, body: 'later' }) as const
    const waiting = () => view.scheduled.map((one) => [one.post.message, one.sendAt])
    const later = async (id: string, message: string, sendAt: number) => {
      await engine.queue(CHAT, { kind: 'schedule', id, sendAt, post: postOf(message) })
      expect(waiting()).toEqual([[message, sendAt]])
      await vi.waitFor(() => expect(engine.pending(CHAT)).toEqual([]))
    }
    await later('e1', 'one', 7)
    await later('e2', 'one', 9)
    expect(waiting()).toEqual([['one', 9]])
    account.place(ME, postOf('one'))
    await engine.sync(CHAT)
    expect(waiting()).toEqual([])
    await later('e3', 'one', 9)
    await vi.waitFor(() => expect(waiting()).toEqual([]))
    await later('e4', 'two', 9)
    expect(waiting()).toEqual([['two', 9]])
    account.place(ME, postOf('two'))
    account.place(ME, { kind: 'delete', id: 'e5', target: 'two' })
    await engine.sync(CHAT)
    expect(waiting()).toEqual([])
  })
  test('drops what waited once another device took it back, though the first question about it fails (lxorb/orden-issues#2808)', async () => {
    const account = new Account()
    const post = { kind: 'post', id: 'e1', message: 'one', body: 'later' } as const
    account.scheduled.set('one', { id: 's1', sendAt: 9, post })
    let ears: Parameters<Host['live']>[2] | undefined
    const live: Host['live'] = (_chat, _since, heard) => {
      ears = heard
      return Promise.resolve(null)
    }
    vi.useFakeTimers()
    try {
      const { view } = await opened(account, 0, new MemoryCache(), live)
      await elapse(0)
      expect(view.scheduled).toHaveLength(1)
      account.scheduled.clear()
      vi.spyOn(account.scheduled, 'values').mockImplementationOnce(() => {
        throw new TypeError('Failed to fetch')
      })
      ears?.scheduled()
      await elapse(60_000)
      expect(view.scheduled).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
  test('keeps a message that came while it was opening', async () => {
    const account = new Account()
    said(account, 3)
    const cache = new SlowCache()
    const { view, engine } = await opened(account, 0, cache)
    let open: () => void = () => undefined
    cache.gate = new Promise((done) => (open = done))
    const reopening = view.latest()
    said(account, 1, 'user:cleo')
    await engine.sync(CHAT)
    open()
    await reopening
    expect(view.messages).toHaveLength(4)
    expect(view.messages.at(-1)?.author).toBe('user:cleo')
  })
  test('shows what comes and what is sent while older ones are read, and has no gap after them (lxorb/orden-issues#2580)', async () => {
    const account = new Account()
    said(account, 1200)
    const cache = new SlowCache()
    const { view, engine } = await opened(account, 0, cache)
    for (let pages = 0; pages < 4; pages++) await view.older()
    let open: () => void = () => undefined
    cache.gate = new Promise((done) => (open = done))
    const paging = view.older()
    said(account, 100, 'user:cleo')
    await engine.sync(CHAT)
    expect(view.messages.at(-1)?.seq).toBe(1300)
    await engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'mine', body: 'hello' })
    expect(view.pending.map((one) => one.id)).toEqual(['mine'])
    await vi.waitFor(() => expect(view.messages.at(-1)?.id).toBe('mine'))
    open()
    await paging
    expect(view.messages.map((one) => one.seq)).toEqual(Array.from({ length: 1000 }, (_, at) => 101 + at))
    expect(view.atEnd).toBe(false)
  })
  test('shows what comes while the account is slow to answer for older ones, which then have what changed in them meanwhile (lxorb/orden-issues#2580)', async () => {
    const account = new SlowAccount()
    said(account, 200)
    const { view, engine } = await opened(account)
    let answer: () => void = () => undefined
    account.gate = new Promise((done) => (answer = done))
    const asked = vi.spyOn(account, 'stateBefore')
    const paging = view.older()
    await vi.waitFor(() => expect(asked).toHaveBeenCalled())
    const target = account.log.flatMap((one) => (one.kind === 'post' && one.seq === 100 ? [one.message] : []))[0] ?? ''
    account.place('user:ben', { kind: 'edit', id: 'e1', target, body: 'mended' })
    said(account, 1, 'user:cleo')
    await engine.sync(CHAT)
    expect(view.messages.at(-1)?.author).toBe('user:cleo')
    answer()
    await paging
    expect(view.messages).toHaveLength(201)
    expect(view.messages[99]?.body).toBe('mended')
  })
  test('shows a chat copied afresh as the copy is, with nothing left of what went meanwhile (lxorb/orden-issues#2756)', async () => {
    const account = new Account()
    account.scheduled.set('late', {
      id: 's1',
      sendAt: 9,
      post: { kind: 'post', id: 'e1', message: 'late', body: 'later' },
    })
    const { view, engine } = await opened(account)
    expect(view.atStart).toBe(true)
    await vi.waitFor(() => expect(view.scheduled).toHaveLength(1))
    said(account, 3)
    await engine.sync(CHAT)
    const last = view.messages.at(-1)?.id ?? ''
    account.place('user:ben', { kind: 'delete', id: 'd1', target: last })
    account.scheduled.clear()
    account.blocked = ['user:zoe']
    await engine.refresh()
    await vi.waitFor(() => expect(view.messages.map((one) => one.seq)).toEqual([1, 2]))
    await vi.waitFor(() => expect(view.scheduled).toEqual([]))
  })
  test('asks the account for no more once it is closed', async () => {
    const account = new Account()
    said(account, 1200)
    const { view } = await opened(account)
    const asked = vi.spyOn(account, 'stateBefore')
    const jumping = view.jump('nobody')
    view.close()
    expect(await jumping).toBeNull()
    expect(asked.mock.calls.length).toBeLessThan(2)
  })
  test.each(['older', 'newer'] as const)('%s ones read before a jump to the end are left out', async (way) => {
    const account = new Account()
    said(account, 900)
    const cache = new SlowCache()
    const { view } = await opened(account, 300, cache)
    let open: () => void = () => undefined
    cache.gate = new Promise((done) => (open = done))
    const paging = view[way]()
    await new Promise((done) => setTimeout(done))
    cache.gate = null
    await view.latest()
    open()
    await paging
    expect(view.messages.map((one) => one.seq)).toEqual(Array.from({ length: 100 }, (_, at) => 801 + at))
    expect(view.atEnd).toBe(true)
  })
  test('draws a post at once and keeps it through its placing', async () => {
    const account = new Account()
    said(account, 3)
    const { view, engine } = await opened(account)
    const drawn: number[] = []
    stops.push(view.watch(() => drawn.push(view.pending.length + view.messages.length)))
    await engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'mine', body: 'hello' })
    await vi.waitFor(() => expect(view.pending).toEqual([]))
    expect(view.messages.at(-1)).toMatchObject({ id: 'mine', body: 'hello', sending: false })
    expect(Math.min(...drawn)).toBeGreaterThanOrEqual(3)
  })
  test('leaves what was marked unread on the screen unread until another message comes', async () => {
    const account = new Account()
    said(account, 3)
    const { view, engine } = await opened(account)
    const reads = (seq: number) => vi.waitFor(() => expect(account.row.readSeq).toBe(seq))
    view.read(3)
    await reads(3)
    view.markUnread(2)
    view.read(3)
    await reads(1)
    said(account, 1, 'user:cleo')
    await engine.sync(CHAT)
    view.read(4)
    await reads(4)
  })
  test('keeps replies in their own list', async () => {
    const account = new Account()
    said(account, 2)
    const parent = account.log[0]
    if (parent?.kind !== 'post') throw new Error('a post first')
    account.place(ME, {
      kind: 'post',
      id: 'r1',
      message: 'reply',
      body: 'yes',
      parent: parent.message,
    })
    const { view } = await opened(account)
    expect(view.messages.map((one) => one.id)).not.toContain('reply')
    expect(view.messages[0]?.replies).toBe(1)
    const replies = view.replies(parent.message)
    await new Promise((done) => setTimeout(done, 0))
    expect(replies.messages.map((one) => one.id)).toEqual(['reply'])
    expect(replies.parent?.id).toBe(parent.message)
  })
  test('a message stands though it is not on the screen, until it is deleted or the chat is closed (lxorb/orden-issues#3512)', async () => {
    const account = new Account()
    said(account, 300, ME)
    const { view, engine } = await opened(account)
    await view.older()
    await view.latest()
    const [first, second] = account.log.flatMap((event) => (event.kind === 'post' ? [event.message] : []))
    if (!first || !second) throw new Error('two posts first')
    expect(view.messages.map((one) => one.id)).not.toContain(first)
    expect(await view.stands(first)).toBe(true)
    await engine.takeBack(CHAT, { kind: 'delete', id: 'd1', target: first })
    expect(await view.stands(first)).toBe(false)
    expect(await view.stands(second)).toBe(true)
    view.close()
    expect(await view.stands(second)).toBe(false)
  })
})

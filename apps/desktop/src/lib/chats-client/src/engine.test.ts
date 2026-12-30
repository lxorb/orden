import { type Event, type Message, ulid, type Who } from '@orden/chats'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { elapse, settle as drained } from '../../../../test/effects/settle'
import { type CacheChange, type CachedChat, MemoryCache, saysEvent } from './cache'
import { ChatEngine, type Remote } from './engine'
import type { Results } from '@orden/chats/wire'
import { keepsRow } from './fold'
import { Account, CHAT, chatRow, messageOf, random } from './test-account'
import { comesBack, goesAway } from '../../../../test/away'

interface Device {
  who: Who
  online: boolean
  cache: MemoryCache
  engine: ChatEngine
}
const engines: ChatEngine[] = []
afterEach(() => {
  for (const engine of engines.splice(0)) engine.stop()
})
async function device(account: Account, who: Who, cache = new MemoryCache()): Promise<Device> {
  const made: Device = { who, online: true, cache, engine: null as unknown as ChatEngine }
  made.engine = new ChatEngine(
    cache,
    account.remote(who, () => made.online),
    () => who,
  )
  engines.push(made.engine)
  await made.engine.load()
  return made
}
async function kept(one: Device): Promise<Map<string, Message>> {
  const out = new Map<string, Message>()
  const asked = new Set<string>()
  let rows = await one.cache.window({ chat: CHAT, limit: 100_000 })
  while (rows.length) {
    const next = []
    for (const row of rows) {
      out.set(row.message.id, row.message)
      if (asked.has(row.message.id)) continue
      asked.add(row.message.id)
      next.push(...(await one.cache.window({ chat: CHAT, parent: row.message.id, limit: 100_000 })))
    }
    rows = next
  }
  return out
}
async function settle(devices: readonly Device[]): Promise<void> {
  for (const one of devices) one.online = true
  for (let round = 0; round < 4; round++) {
    for (const one of devices) {
      await one.engine.flushAll()
      await one.engine.refresh()
      await one.engine.sync(CHAT)
      while (await one.engine.fill(CHAT)) {
        // A page at a time, to the chat's first message.
      }
    }
  }
}
async function expectOneState(account: Account, devices: readonly Device[]): Promise<void> {
  const truth = new Map([...account.messages()].filter(([, message]) => keepsRow(message)))
  for (const one of devices) {
    expect(await kept(one), one.who).toEqual(truth)
    const left = one.engine.pending(CHAT).map((row) => row.refused)
    expect(
      left.filter((refused) => refused !== 'gone'),
      one.who,
    ).toEqual([])
  }
}
describe('three devices in one chat', () => {
  test('offline posts, edits and deletes crossing end in one state', async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const next = random(seed)
      const account = new Account()
      const devices = [
        await device(account, 'user:ana'),
        await device(account, 'user:ben'),
        await device(account, 'guest:cy'),
      ]
      let clock = 1_000
      const id = () => ulid((clock += 1), next)
      for (let step = 0; step < 60; step++) {
        const one = devices[Math.floor(next() * devices.length)]!
        const roll = next()
        if (roll < 0.1) {
          one.online = !one.online
          continue
        }
        if (roll < 0.2) {
          await one.engine.sync(CHAT)
          continue
        }
        const known = [...(await kept(one)).values()].filter((message) => !message.deleted)
        const target = known[Math.floor(next() * known.length)]
        let event: Event
        if (!target || roll < 0.5) {
          const parent = target && next() < 0.3 ? target.id : undefined
          event = {
            kind: 'post',
            id: id(),
            message: id(),
            body: `said ${String(step)}`,
            ...(parent ? { parent } : {}),
          }
        } else if (roll < 0.65) {
          event = { kind: 'edit', id: id(), target: target.id, body: `again ${String(step)}` }
        } else if (roll < 0.75) {
          event = { kind: 'delete', id: id(), target: target.id }
        } else {
          event = { kind: 'react', id: id(), target: target.id, emoji: '👍', on: next() < 0.7 }
        }
        if ((event.kind === 'edit' || event.kind === 'delete') && target?.author !== one.who) continue
        await one.engine.queue(CHAT, event)
      }
      await settle(devices)
      await expectOneState(account, devices)
    }
  })
  test('a write the disk refuses leaves no gap, whichever it was', async () => {
    for (let at = 0, failed = true; failed; at++) {
      failed = false
      const account = new Account()
      const ana = await device(account, 'user:ana')
      const write = ana.cache.write.bind(ana.cache)
      let left = at
      ana.cache.write = (changes) => {
        if (!changes.some((one) => one.t === 'message') || left-- !== 0) return write(changes)
        failed = true
        return Promise.reject(new Error('no room'))
      }
      for (const from of [0, 12]) {
        for (let one = from; one < from + 12; one++) {
          account.place('user:ben', { kind: 'post', id: `e${String(one)}`, message: `m${String(one)}`, body: 'said' })
        }
        await settle([ana]).catch(() => undefined)
      }
      await settle([ana])
      await expectOneState(account, [ana])
    }
  })
  test.each(['away', 'back'])('words the account took are let go though the chat left and is %s', async (now) => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    let answer: () => void = () => undefined
    const slow = new Promise<void>((go) => (answer = go))
    const remote = account.remote('user:ana', () => true)
    const post = vi.fn<Remote['post']>(async (chat, events) => {
      const said = await remote.post(chat, events)
      await slow
      return said
    })
    ana.engine = new ChatEngine(ana.cache, { ...remote, post }, () => 'user:ana')
    engines.push(ana.engine)
    await ana.engine.refresh()
    await ana.engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'hello' })
    await vi.waitFor(() => expect(account.log).toHaveLength(1))
    account.listed = false
    await ana.engine.refresh()
    account.listed = now === 'back'
    await ana.engine.refresh()
    answer()
    await vi.waitFor(async () => expect(await ana.cache.outbox()).toEqual([]))
    account.listed = true
    await settle([ana])
    await expectOneState(account, [ana])
  })
  test('an outbox outlives a crash and is placed once', async () => {
    const account = new Account()
    const cache = new MemoryCache()
    const first = await device(account, 'user:ana', cache)
    first.online = false
    const next = random(9)
    let clock = 1_000
    const id = () => ulid((clock += 1), next)
    const message = id()
    await first.engine.queue(CHAT, { kind: 'post', id: id(), message, body: 'before the crash' })
    await first.engine.queue(CHAT, { kind: 'edit', id: id(), target: message, body: 'and after' })
    const [post] = await cache.outbox()
    if (post && saysEvent(post)) account.place('user:ana', post.event)
    first.engine.stop()
    const again = await device(account, 'user:ana', cache)
    expect(again.engine.pending(CHAT)).toHaveLength(2)
    await settle([again])
    expect(account.log.map((one) => one.kind)).toEqual(['post', 'edit'])
    await expectOneState(account, [again])
    expect((await kept(again)).get(message)?.body).toBe('and after')
  })
  test('a message the account did not take is sent again by itself, though the phone has the app in the background', async () => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    vi.useFakeTimers()
    goesAway()
    try {
      ana.online = false
      await ana.engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'on the train' })
      await elapse(60_000)
      expect(account.log).toEqual([])
      ana.online = true
      await elapse(60_000)
      expect(account.log.map((one) => one.kind)).toEqual(['post'])
    } finally {
      comesBack()
      vi.useRealTimers()
    }
  })
  test('a chat of which the account says there is more, and gives nothing, is asked for again by itself (lxorb/orden-issues#3412)', async () => {
    const account = new Account()
    const remote = account.remote('user:ana', () => true)
    const engine = new ChatEngine(new MemoryCache(), remote, () => 'user:ana')
    engines.push(engine)
    await engine.load()
    account.place('user:ben', { kind: 'post', id: 'e1', message: 'm1', body: 'Morning' })
    await engine.sync(CHAT)
    account.place('user:ben', { kind: 'post', id: 'e2', message: 'm2', body: 'Are you there?' })
    const seq = engine.chats.get(CHAT)?.seq ?? 0
    const events = vi.spyOn(remote, 'events').mockResolvedValueOnce({ events: [], more: true })
    vi.useFakeTimers()
    try {
      await engine.sync(CHAT)
      expect(engine.chats.get(CHAT)?.seq).toBe(seq)
      await elapse(60_000)
      expect(engine.chats.get(CHAT)?.seq).toBe(seq + 1)
    } finally {
      events.mockRestore()
      vi.useRealTimers()
    }
  })
  test.each(['gives nothing', 'is not reached'])(
    'a second fetch of a chat that %s while the first comes whole is made again by itself (lxorb/orden-issues#3412)',
    async (fault) => {
      const account = new Account()
      const remote = account.remote('user:ana', () => true)
      const engine = new ChatEngine(new MemoryCache(), remote, () => 'user:ana')
      engines.push(engine)
      await engine.load()
      account.place('user:ben', { kind: 'post', id: 'e1', message: 'm1', body: 'Morning' })
      await engine.sync(CHAT)
      const seq = engine.chats.get(CHAT)?.seq ?? 0
      const real = remote.events.bind(remote)
      const events = vi.spyOn(remote, 'events')
      events.mockImplementationOnce(async (id, since) => {
        const page = await real(id, since)
        account.place('user:ben', { kind: 'post', id: 'e2', message: 'm2', body: 'Are you there?' })
        return page
      })
      if (fault === 'gives nothing') events.mockResolvedValueOnce({ events: [], more: true })
      else events.mockRejectedValueOnce(new Error('offline'))
      vi.useFakeTimers()
      try {
        await Promise.allSettled([engine.sync(CHAT), engine.sync(CHAT)])
        expect(engine.chats.get(CHAT)?.seq).toBe(seq)
        await elapse(60_000)
        expect(engine.chats.get(CHAT)?.seq).toBe(seq + 1)
      } finally {
        events.mockRestore()
        vi.useRealTimers()
      }
    },
  )
  test('a chat of which the first copy did not come is asked for again by itself (lxorb/orden-issues#3412)', async () => {
    const account = new Account()
    const remote = account.remote('user:ana', () => true)
    const engine = new ChatEngine(new MemoryCache(), remote, () => 'user:ana')
    engines.push(engine)
    await engine.load()
    account.place('user:ben', { kind: 'post', id: 'e1', message: 'm1', body: 'Morning' })
    vi.useFakeTimers()
    try {
      const state = vi.spyOn(remote, 'state').mockResolvedValue(null)
      await engine.refresh()
      await engine.sync(CHAT)
      expect(engine.chats.get(CHAT)?.seq).toBe(0)
      state.mockRestore()
      await elapse(60_000)
      expect(engine.chats.get(CHAT)?.seq).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
  test('sending all that waits ends well when a chat cannot be fetched after it, and the message is not left waiting (lxorb/orden-issues#3412)', async () => {
    const account = new Account()
    let online = true
    const remote = account.remote('user:ana', () => online)
    const engine = new ChatEngine(new MemoryCache(), remote, () => 'user:ana')
    engines.push(engine)
    await engine.load()
    account.place('user:ben', { kind: 'post', id: 'e1', message: 'm1', body: 'Morning' })
    vi.useFakeTimers()
    try {
      await engine.refresh()
      await engine.sync(CHAT)
      online = false
      await engine.queue(CHAT, { kind: 'post', id: 'e2', message: 'm2', body: 'Yes' })
      await elapse(10)
      online = true
      const events = vi.spyOn(remote, 'events').mockRejectedValueOnce(new Error('offline'))
      await expect(engine.flushAll()).resolves.toBeUndefined()
      expect(events).toHaveBeenCalledOnce()
      expect(engine.pending(CHAT)).toHaveLength(1)
      await elapse(60_000)
      expect(engine.pending(CHAT)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
  test('a chat is fetched by one at a time, also when the hub tells of more while an own message goes up (lxorb/orden-issues#3412)', async () => {
    const account = new Account()
    const remote = account.remote('user:ana', () => true)
    const engine = new ChatEngine(new MemoryCache(), remote, () => 'user:ana')
    engines.push(engine)
    await engine.load()
    account.place('user:ben', { kind: 'post', id: 'e1', message: 'm1', body: 'Morning' })
    await engine.refresh()
    await engine.sync(CHAT)
    const arrived: string[] = []
    engine.listen((change) => {
      if (change.t === 'messages') arrived.push(...change.arrived.map(({ id }) => id))
    })
    const real = remote.events.bind(remote)
    let [open, most] = [0, 0]
    let goesOn: () => void = () => undefined
    const held = new Promise<void>((resolve) => (goesOn = resolve))
    const events = vi.spyOn(remote, 'events').mockImplementation(async (id, since) => {
      open += 1
      most = Math.max(most, open)
      const page = await real(id, since)
      await held
      open -= 1
      return page
    })
    account.place('user:ben', { kind: 'post', id: 'e2', message: 'm2', body: 'Are you there?' })
    vi.useFakeTimers()
    try {
      await engine.queue(CHAT, { kind: 'post', id: 'e3', message: 'm3', body: 'Yes' })
      await elapse(10)
      expect(events).toHaveBeenCalledOnce()
      engine.behind(CHAT, 3)
      await elapse(10)
      goesOn()
      await engine.sync(CHAT)
    } finally {
      vi.useRealTimers()
    }
    expect(most).toBe(1)
    expect(arrived.filter((id) => id === 'm2')).toHaveLength(1)
    expect(engine.chats.get(CHAT)?.seq).toBe(3)
  })
  test('a chat muted offline stays muted through a restart until the account takes it, and shows the account’s row once refused (lxorb/orden-issues#2526)', async () => {
    const account = new Account()
    const cache = new MemoryCache()
    const first = await device(account, 'user:ana', cache)
    await first.engine.refresh()
    first.online = false
    const notify = (one: Device, notify: 'nothing' | 'all') =>
      one.engine.changeRow(CHAT, () => ({ notify, mutedUntil: null }))
    await notify(first, 'all')
    await notify(first, 'nothing')
    first.engine.stop()
    const again = await device(account, 'user:ana', cache)
    expect(again.engine.rowOf(CHAT)?.notify).toBe('nothing')
    await vi.waitFor(async () => expect(await cache.outbox()).toHaveLength(1))
    await again.engine.flushAll()
    await vi.waitFor(async () => expect(await cache.outbox()).toEqual([]))
    expect(account.row.notify).toBe('nothing')
    account.refusesRow = true
    await notify(again, 'all')
    await vi.waitFor(async () => expect(await cache.outbox()).toEqual([]))
    expect(again.engine.rowOf(CHAT)?.notify).toBe('nothing')
  })
  test('how far was read offline stays through a restart and whatever the account lists, until the account has it (lxorb/orden-issues#2818)', async () => {
    const account = new Account()
    for (const n of [1, 2, 3]) account.place('user:ben', { kind: 'post', id: `p${n}`, message: `m${n}`, body: 'new' })
    account.row = { readSeq: 1 }
    const cache = new MemoryCache()
    const first = await device(account, 'user:ana', cache)
    await settle([first])
    first.online = false
    const kept = [await first.engine.readTo(CHAT, 3), await first.engine.readTo(CHAT, 2)]
    expect([...kept, await first.engine.readTo('not listed yet', 3)]).toEqual([true, true, false])
    first.engine.stop()
    account.refusesRow = null
    const again = await device(account, 'user:ana', cache)
    await again.engine.refresh()
    expect([again.engine.rowOf(CHAT)?.readSeq, account.row.readSeq]).toEqual([3, 1])
    account.refusesRow = false
    await again.engine.flushAll()
    expect([await cache.outbox(), account.row.readSeq]).toEqual([[], 3])
    await again.engine.readTo(CHAT, 0, true)
    await vi.waitFor(() => expect(account.row.readSeq).toBe(0))
    await again.engine.refresh()
    expect(again.engine.rowOf(CHAT)?.readSeq).toBe(0)
  })
  test('a new message whose fetching failed is fetched again by itself, and is heard as new once (lxorb/orden-issues#2830)', async () => {
    vi.useFakeTimers()
    comesBack()
    const account = new Account()
    const ana = await device(account, 'user:ana')
    const heard: string[] = []
    ana.engine.listen((change) => {
      if (change.t === 'messages') heard.push(...change.arrived.map((one) => one.id))
    })
    try {
      await settle([ana])
      account.place('user:ben', { kind: 'post', id: 'p1', message: 'm1', body: 'one' })
      ana.online = false
      const said = { t: 'chat', chat: CHAT, seq: 1, at: 1, by: 'user:ben', mention: false } as const
      ana.engine.poked({ ...said, readSeq: 0, mentions: 0 })
      await elapse(1_000)
      ana.online = true
      await elapse(60_000)
      expect([...(await kept(ana)).keys()]).toEqual(['m1'])
      account.place('user:ben', { kind: 'post', id: 'p2', message: 'm2', body: 'two' })
      vi.spyOn(ana.cache, 'write').mockRejectedValueOnce(new Error('the disk took it back'))
      ana.engine.poked({ ...said, seq: 2, readSeq: 0, mentions: 0 })
      await elapse(60_000)
      expect((await kept(ana)).size).toBe(2)
      ana.engine.poked({ ...said, seq: 2, readSeq: 0, mentions: 0 })
      await ana.engine.refresh()
      await ana.engine.sync(CHAT)
      expect(heard).toEqual(['m1', 'm2'])
    } finally {
      vi.useRealTimers()
    }
  })
  test('a list asked for before a poke came does not put back what the poke said (lxorb/orden-issues#2817)', async () => {
    const account = new Account()
    account.place('user:ben', { kind: 'post', id: 'p1', message: 'm1', body: 'one' })
    account.row = { mentions: 1 }
    const ana = await device(account, 'user:ana')
    await settle([ana])
    const listing = ana.engine.refresh()
    ana.engine.poked({ t: 'chat', chat: CHAT, seq: 1, at: 1, by: 'user:ben', mention: false, readSeq: 1, mentions: 0 })
    await listing
    expect(ana.engine.rowOf(CHAT)).toMatchObject({ readSeq: 1, mentions: 0 })
    account.row = { readSeq: 0, mentions: 2 }
    await ana.engine.refresh()
    expect(ana.engine.rowOf(CHAT)).toMatchObject({ readSeq: 0, mentions: 2 })
  })
  test('of what the account refuses only words stay, and an edit whose message is gone is sent as a new message once tried again (lxorb/orden-issues#2178)', async () => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    await ana.engine.queue(CHAT, { kind: 'react', id: 'e1', target: 'nobody', emoji: '👍', on: true })
    await ana.engine.queue(CHAT, { kind: 'edit', id: 'e2', target: 'nobody', body: 'mended' })
    await settle([ana])
    expect((await ana.cache.outbox()).map((row) => [row.id, row.refused])).toEqual([['e2', 'gone']])
    await ana.engine.retry(CHAT, 'e2')
    await settle([ana])
    expect(await ana.cache.outbox()).toEqual([])
    expect([...account.messages().values()].map((one) => one.body)).toEqual(['mended'])
  })
  test.each([
    ['tried again while the chat is away', 1, true],
    ['to a message older than the first page', 12, false],
  ])('an edit %s changes its message once the chat is back (lxorb/orden-issues#2178)', async (_, posts, early) => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    const written = Array.from({ length: posts }, (_one, at) => `m${String(at)}`)
    for (const id of written) account.place('user:ana', { kind: 'post', id: `p${id}`, message: id, body: id })
    await settle([ana])
    ana.online = false
    await ana.engine.queue(CHAT, { kind: 'edit', id: 'e1', target: 'm0', body: 'mended' })
    ana.online = true
    account.listed = false
    await ana.engine.refresh()
    if (early) {
      await ana.engine.retry(CHAT, 'm0')
      await vi.waitFor(() => expect(ana.engine.pending(CHAT).map((row) => row.refused)).toEqual(['role']))
    }
    account.listed = true
    await ana.engine.refresh()
    await ana.engine.retry(CHAT, 'm0')
    await settle([ana])
    expect(await ana.cache.outbox()).toEqual([])
    expect([...account.messages().values()].map((one) => one.body)).toEqual(['mended', ...written.slice(1)])
  })
  test('only their own post marks a chat read, not their edit or reaction (lxorb/orden-issues#2754)', async () => {
    const account = new Account()
    account.place('user:ana', { kind: 'post', id: 'p1', message: 'm1', body: 'mine' })
    const ana = await device(account, 'user:ana')
    await settle([ana])
    account.place('user:ben', { kind: 'post', id: 'p2', message: 'm2', body: 'unseen' })
    account.place('user:ana', { kind: 'edit', id: 'e1', target: 'm1', body: 'mended' })
    account.place('user:ana', { kind: 'react', id: 'e2', target: 'm1', emoji: '👍', on: true })
    await ana.engine.sync(CHAT)
    expect(ana.engine.rowOf(CHAT)?.readSeq).toBe(0)
    account.place('user:ana', { kind: 'post', id: 'p3', message: 'm3', body: 'answer' })
    await ana.engine.sync(CHAT)
    expect(ana.engine.rowOf(CHAT)?.readSeq).toBe(5)
  })
  test('what the disk refuses to let go stays owed until it writes again (lxorb/orden-issues#2755)', async () => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    await ana.engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'hello', parent: 'nobody' })
    await vi.waitFor(() => expect(ana.engine.pending(CHAT)[0]?.refused).toBe('gone'))
    const write = vi.spyOn(ana.cache, 'write').mockRejectedValue(new Error('the disk is full'))
    const outbox = ana.engine.pending(CHAT)
    await expect(ana.engine.discard(CHAT, 'm1')).rejects.toThrow('the disk is full')
    await expect(ana.engine.retry(CHAT, 'm1')).rejects.toThrow('the disk is full')
    await expect(ana.engine.takeBack(CHAT, { kind: 'delete', id: 'e2', target: 'm1' })).rejects.toThrow()
    expect(ana.engine.pending(CHAT)).toEqual(outbox)
    write.mockRestore()
    await ana.engine.takeBack(CHAT, { kind: 'delete', id: 'e2', target: 'm1' })
    await settle([ana])
    expect(await ana.cache.outbox()).toEqual([])
  })
  test('a message that went is let go by itself once the disk that refused it writes again (lxorb/orden-issues#2755)', async () => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    const write = ana.cache.write.bind(ana.cache)
    let full = true
    vi.spyOn(ana.cache, 'write').mockImplementation((changes) =>
      full && changes.some((one) => one.t === 'unqueue')
        ? Promise.reject(new Error('the disk is full'))
        : write(changes),
    )
    vi.useFakeTimers()
    try {
      await ana.engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'hello' })
      await elapse(1_000)
      expect([account.head, await ana.cache.outbox()]).toMatchObject([1, [{ id: 'e1' }]])
      full = false
      await elapse(60_000)
      expect(await ana.cache.outbox()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
  test('a message taken back just as its answer comes keeps its files for the draft (lxorb/orden-issues#2755)', async () => {
    const account = new Account()
    const cache = new MemoryCache()
    const remote = account.remote('user:ana', () => true)
    const gates: (() => void)[] = []
    const gate = () => new Promise<void>((go) => gates.push(go))
    const post: Remote['post'] = async (chat, events) => {
      const said = await remote.post(chat, events)
      await gate()
      return said
    }
    const engine = new ChatEngine(cache, { ...remote, post }, () => 'user:ana')
    engines.push(engine)
    await engine.refresh()
    await engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'hello' }, undefined, ['f1'])
    await vi.waitFor(() => expect(gates).toHaveLength(1))
    const went: string[] = []
    engine.listen((change) => change.t === 'outbox' && went.push(...(change.went ?? [])))
    const write = cache.write.bind(cache)
    vi.spyOn(cache, 'write').mockImplementationOnce((changes) => gate().then(() => write(changes)))
    const back = engine.unsend(CHAT, () =>
      Promise.resolve({ event: { kind: 'delete', id: 'e2', target: 'm1' }, also: [] }),
    )
    await vi.waitFor(() => expect(gates).toHaveLength(2))
    gates[0]?.()
    await engine.sync(CHAT)
    gates[1]?.()
    await back
    await vi.waitFor(() => expect(engine.pending(CHAT).map((row) => row.id)).toEqual(['e2']))
    expect(went).toEqual([])
  })
  test('a row let go while its batch is on the way is not kept again by the answer (lxorb/orden-issues#2158)', async () => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    const held: (() => void)[] = []
    const remote = account.remote('user:ana', () => true)
    const engine = new ChatEngine(
      ana.cache,
      {
        ...remote,
        post: async (chat, events) => {
          await new Promise<void>((go) => held.push(go))
          return remote.post(chat, events)
        },
      },
      () => 'user:ana',
    )
    engines.push(engine)
    await engine.queue(CHAT, { kind: 'edit', id: 'e1', target: 'never-placed', body: 'again' })
    await vi.waitFor(() => expect(held).toHaveLength(1))
    await engine.drop((row) => row.id === 'e1')
    const answered = new Promise<void>((heard) => engine.listen((change) => change.t === 'outbox' && heard()))
    for (const go of held.splice(0)) go()
    await answered
    expect(await ana.cache.outbox()).toEqual([])
    expect(engine.pending(CHAT)).toEqual([])
  })
})
describe('a stopped engine', () => {
  test('sends no more of its outbox once stopped, though batches were left', async () => {
    let online = false
    const posted: number[] = []
    let engine: ChatEngine | null = null
    const remote: Remote = {
      list: () => Promise.resolve(null),
      events: () => Promise.resolve(null),
      state: () => Promise.resolve(null),
      row: () => Promise.resolve(null),
      post: (_chat, events) => {
        if (!online) return Promise.resolve(null)
        posted.push(events.length)
        engine?.stop()
        return Promise.resolve({
          results: events.map((one, at) => ({
            id: one.id,
            seq: posted.length * 100 + at + 1,
            at: 1,
          })),
        })
      },
    }
    engine = new ChatEngine(new MemoryCache(), remote, () => 'user:ana')
    engines.push(engine)
    await engine.load()
    const next = random(3)
    for (let one = 0; one < 80; one++) {
      await engine.queue(CHAT, {
        kind: 'post',
        id: ulid(1_000 + one, next),
        message: ulid(2_000 + one, next),
        body: `line ${String(one)}`,
      })
    }
    await drained()
    online = true
    await engine.flush(CHAT)
    expect(posted).toEqual([50])
  })
  test('asks the account for no more of a chat once stopped, though the chat was never copied', async () => {
    let asked = 0
    const remote: Remote = {
      list: () => Promise.resolve(null),
      events: () => Promise.resolve(null),
      state: () => {
        asked += 1
        return Promise.resolve(
          asked > 3 ? null : { messages: [], meta: { topic: '', posting: 'writers', slowmode: 0 }, seq: 0, next: 1 },
        )
      },
      row: () => Promise.resolve(null),
      post: () => Promise.resolve(null),
    }
    const engine = new ChatEngine(new MemoryCache(), remote, () => 'user:ana')
    engines.push(engine)
    await engine.load()
    engine.stop()
    await engine.sync(CHAT)
    await engine.sync(CHAT)
    expect(asked).toBe(0)
  })
  test('writes nothing it is answered once stopped, and asks nothing more', async () => {
    const meta = { topic: '', posting: 'writers' as const, slowmode: 0 }
    const known = (more: Partial<CachedChat>): CacheChange => ({
      t: 'chat',
      chat: {
        id: CHAT,
        seq: 1,
        under: [],
        older: null,
        complete: true,
        row: chatRow(CHAT, { lastSeq: 2 }),
        ...more,
      },
    })
    const waiting: CacheChange = {
      t: 'queue',
      row: {
        id: 'e9',
        chat: CHAT,
        event: { kind: 'post', id: 'e9', message: 'm9', body: 'nine' },
        madeAt: 1,
        tries: 0,
        refused: null,
      },
    }
    const late: [string, CacheChange[], (engine: ChatEngine) => Promise<unknown>, unknown][] = [
      ['a first copy', [], (engine) => engine.sync(CHAT), { messages: [messageOf(1)], meta, seq: 1, next: null }],
      [
        'a page of events',
        [known({})],
        (engine) => engine.sync(CHAT),
        {
          events: [{ kind: 'post', id: 'e2', message: 'm2', body: 'two', seq: 2, at: 2000, author: 'user:bo' }],
          more: false,
        },
      ],
      [
        'an older page',
        [known({ seq: 3, older: 2, complete: false })],
        (engine) => engine.fill(CHAT),
        { messages: [messageOf(1)], meta, seq: 3, next: null },
      ],
      ['the answer to a post', [waiting], (engine) => engine.flush(CHAT), { results: [{ id: 'e9', refused: 'role' }] }],
    ]
    for (const [what, seed, act, answer] of late) {
      const asked: string[] = []
      let answered: (value: unknown) => void = () => undefined
      const held = (kind: string) => () => {
        asked.push(kind)
        return new Promise<never>((go) => (answered = go as (value: unknown) => void))
      }
      const remote: Remote = {
        list: held('list'),
        events: held('events'),
        state: held('state'),
        post: held('post'),
        row: held('row'),
      }
      const cache = new MemoryCache()
      await cache.write(seed)
      const engine = new ChatEngine(cache, remote, () => 'user:ana')
      engines.push(engine)
      await engine.load()
      const kept = async () =>
        structuredClone([await cache.chats(), await cache.window({ chat: CHAT, limit: 10 }), await cache.outbox()])
      const before = await kept()
      const acting = act(engine)
      await vi.waitFor(() => expect(asked).toHaveLength(1))
      engine.stop()
      answered(answer)
      await acting
      await Promise.all([
        engine.refresh(),
        engine.fill(CHAT),
        engine.sync(CHAT),
        engine.flush(CHAT),
        engine.drop((row) => row.id === 'e9'),
      ])
      expect([what, asked.length, engine.lists(CHAT), await kept()]).toEqual([what, 1, false, before])
    }
  })
})
describe('a chat the account ended (#2321)', () => {
  test('leaves the list when a poke for it finds it gone', async () => {
    const { ApiError } = await import('../../accounts/src/api')
    const { chatRow } = await import('./test-account')
    let ended = false
    const remote: Remote = {
      list: () => Promise.resolve({ chats: ended ? [] : [chatRow(CHAT)] }),
      events: () => (ended ? Promise.reject(new ApiError(404, 'gone')) : Promise.resolve({ events: [], more: false })),
      state: () => (ended ? Promise.reject(new ApiError(404, 'gone')) : Promise.resolve(null)),
      post: () => Promise.resolve(null),
      row: () => Promise.resolve(null),
    }
    const engine = new ChatEngine(new MemoryCache(), remote, () => 'user:me')
    engines.push(engine)
    await engine.load()
    await engine.refresh()
    expect(engine.chats.get(CHAT)?.row?.id).toBe(CHAT)
    ended = true
    engine.poked({ t: 'chat', chat: CHAT, seq: 9, at: 9, by: 'user:you', mention: false })
    await vi.waitFor(() => expect(engine.chats.get(CHAT)?.row ?? null).toBeNull())
  })
})
describe('a chat some of whose events are kept from the reader', () => {
  test('is copied to its end when its last events are kept back, and is not asked for again', async () => {
    const account = new Account()
    account.place('user:ana', { kind: 'post', id: 'e1', message: 'm1', body: 'Morning' })
    account.place('user:ben', { kind: 'post', id: 'e2', message: 'm2', body: 'Buy my course' })
    account.blocked = ['user:ben']
    const remote = account.remote('user:me', () => true)
    let asked = 0
    const counted: Remote = { ...remote, events: (chat, after) => ((asked += 1), remote.events(chat, after)) }
    const engine = new ChatEngine(new MemoryCache(), counted, () => 'user:me')
    engines.push(engine)
    await engine.load()
    await engine.refresh()
    await engine.sync(CHAT)
    await engine.sync(CHAT)
    account.place('user:ben', { kind: 'post', id: 'e3', message: 'm3', body: 'Last chance' })
    await engine.refresh()
    await engine.sync(CHAT)
    const before = asked
    await engine.catchUpAll()
    expect([engine.chats.get(CHAT)?.seq, asked]).toEqual([3, before])
  })
  test('copied afresh keeps the words waiting in its composer', async () => {
    const account = new Account()
    account.place('user:ana', { kind: 'post', id: 'e1', message: 'm1', body: 'Morning' })
    const one = await device(account, 'user:me')
    await one.engine.refresh()
    await one.engine.sync(CHAT)
    await one.cache.write([{ t: 'draft', draft: { chat: CHAT, text: 'half a thought', at: 5 } }])
    account.blocked = ['user:ben']
    await one.engine.sync(CHAT)
    expect(one.engine.chats.get(CHAT)?.under).toEqual(['user:ben'])
    expect(await one.cache.drafts()).toEqual([{ chat: CHAT, text: 'half a thought', at: 5 }])
    expect([...(await kept(one)).values()].map((message) => message.body)).toEqual(['Morning'])
  })
  test('has all of them once another device takes the block off, though newer ones came live before that was heard', async () => {
    const account = new Account()
    const one = await device(account, 'user:me')
    await one.engine.refresh()
    const say = (who: Who, message: string) => account.place(who, { kind: 'post', id: message, message, body: message })
    say('user:ana', 'm1')
    account.blocked = ['user:ben']
    await one.engine.sync(CHAT)
    say('user:ben', 'm2')
    say('user:ana', 'm3')
    await one.engine.sync(CHAT)
    account.blocked = []
    say('user:ana', 'm4')
    await one.engine.heard(CHAT, account.log.slice(3))
    expect([...(await kept(one)).keys()]).toEqual(['m1', 'm3', 'm4'])
    await one.engine.refresh()
    await vi.waitFor(async () => expect([...(await kept(one)).keys()]).toEqual(['m1', 'm2', 'm3', 'm4']))
  })
})
describe('a message taken back on its way (lxorb/orden-issues#2172)', () => {
  interface Flight {
    events: readonly Event[]
    answer: (results: Results | null) => void
    results: Results | null
    answered: boolean
    over: boolean
  }
  afterEach(() => {
    vi.useRealTimers()
  })
  async function twoWindows(seed: number, about: 'react' | 'edit' | null) {
    const next = random(seed)
    const account = new Account()
    const cache = new MemoryCache()
    const flights: Flight[] = []
    const held = { on: true }
    const windowOf = async () => {
      const remote = account.remote('user:ana', () => true)
      const engine = new ChatEngine(
        cache,
        {
          ...remote,
          post: (chat, events) =>
            held.on
              ? new Promise((answer) => flights.push({ events, answer, results: null, answered: false, over: false }))
              : remote.post(chat, events),
        },
        () => 'user:ana',
      )
      engines.push(engine)
      await engine.load()
      return engine
    }
    let clock = 1_000
    const id = () => ulid((clock += 1), next)
    const message = id()
    const first = await windowOf()
    await first.queue(CHAT, { kind: 'post', id: id(), message, body: 'not this' })
    if (about === 'react') await first.queue(CHAT, { kind: 'react', id: id(), target: message, emoji: '👍', on: true })
    if (about === 'edit') await first.queue(CHAT, { kind: 'edit', id: id(), target: message, body: 'nor this' })
    const second = await windowOf()
    void second.flush(CHAT)
    await drained()
    const takeBack = () => first.takeBack(CHAT, { kind: 'delete', id: id(), target: message })
    const deliver = (flight: Flight) => {
      flight.results = { results: flight.events.map((event) => account.place('user:ana', event)) }
    }
    const answer = async (flight: Flight, lost = false) => {
      flight.answered = true
      flight.answer(lost ? null : flight.results)
      await drained()
    }
    const ended = async () => {
      held.on = false
      for (const flight of flights) if (!flight.answered) flight.answer(null)
      vi.useRealTimers()
      for (let round = 0; round < 3; round++) {
        for (const engine of [first, second]) {
          await engine.flushAll()
          await engine.refresh()
          await engine.sync(CHAT)
        }
      }
      const left = account.messages().get(message)
      return [left?.deleted ?? true, first.pending(CHAT), second.pending(CHAT), await cache.outbox()]
    }
    return { next, account, flights, takeBack, deliver, answer, ended }
  }
  const clean = [true, [], [], []]
  test.each([null, 'react', 'edit'] as const)(
    'a delete that reaches the account before its post keeps it off, and both windows let their rows go (sent with it: %s)',
    async (about) => {
      vi.useFakeTimers()
      const { account, flights, takeBack, deliver, answer, ended } = await twoWindows(7, about)
      const [firstPost, secondPost] = flights
      if (!firstPost || !secondPost) throw new Error('both windows send the post')
      await answer(firstPost, true)
      await takeBack()
      await drained()
      const erase = flights[2]
      if (!erase) throw new Error('the delete is sent')
      deliver(erase)
      await answer(erase)
      deliver(secondPost)
      await answer(secondPost)
      deliver(firstPost)
      expect(account.log).toEqual([])
      expect(await ended()).toEqual(clean)
      expect(account.log).toEqual([])
    },
  )
  test('is left on the account in no order of arrival, and leaves no row in either window', async () => {
    vi.useFakeTimers()
    for (let seed = 1; seed <= 60; seed++) {
      const { next, flights, takeBack, deliver, answer, ended } = await twoWindows(
        seed,
        ([null, 'react', 'edit'] as const)[seed % 3] ?? null,
      )
      let takenBack = false
      const open = () => flights.filter((one) => !one.over)
      for (let step = 0; step < 200 && (!takenBack || open().length); step++) {
        const roll = next()
        const flight = open()[Math.floor(next() * open().length)]
        if (!takenBack && (roll < 0.2 || !flight)) {
          await takeBack()
          takenBack = true
        } else if (roll < 0.3 || !flight) {
          await elapse(60_000)
        } else if (!flight.results && next() < (flight.answered ? 0.5 : 0.35)) {
          deliver(flight)
        } else if (!flight.answered) {
          await answer(flight, !flight.results || next() < 0.3)
        } else {
          flight.over = true
        }
        if (flight?.results && flight.answered) flight.over = true
        await drained()
      }
      expect([seed, ...(await ended())]).toEqual([seed, ...clean])
      vi.useFakeTimers()
    }
  })
  test('a delete the account refuses stays, whether its message was seen here or not', async () => {
    const account = new Account()
    account.place('user:ana', { kind: 'post', id: 'e1', message: 'm1', body: 'seen' })
    const ana = await device(account, 'user:ana')
    await settle([ana])
    const refusing: Remote = {
      ...account.remote('user:ana', () => true),
      post: (_chat, events) =>
        Promise.resolve({ results: events.map((one) => ({ id: one.id, refused: 'role' as const })) }),
    }
    const engine = new ChatEngine(ana.cache, refusing, () => 'user:ana')
    engines.push(engine)
    await engine.load()
    await engine.queue(CHAT, { kind: 'delete', id: 'e8', target: 'm1' })
    await engine.queue(CHAT, { kind: 'delete', id: 'e9', target: 'never-seen' })
    await vi.waitFor(async () => {
      expect((await ana.cache.outbox()).map((row) => [row.id, row.refused])).toEqual([
        ['e8', 'role'],
        ['e9', 'role'],
      ])
    })
  })
})
describe('two windows on one outbox store (lxorb/orden-issues#2179)', () => {
  test('an answer or a Try again in one window never brings back a row the other let go', async () => {
    const account = new Account()
    const cache = new MemoryCache()
    const first = await device(account, 'user:ana', cache)
    first.online = false
    await first.engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'one', parent: 'nowhere' })
    await first.engine.queue(CHAT, { kind: 'post', id: 'e2', message: 'm2', body: 'two', parent: 'nowhere' })
    const second = await device(account, 'user:ana', cache)
    await first.engine.drop((row) => row.id === 'e1')
    await second.engine.flush(CHAT)
    expect(second.engine.pending(CHAT).map((row) => [row.id, row.refused])).toEqual([
      ['e1', 'gone'],
      ['e2', 'gone'],
    ])
    await first.engine.drop((row) => row.id === 'e2')
    await second.engine.retry(CHAT, 'm2')
    second.online = false
    await second.engine.flush(CHAT)
    expect(await cache.outbox()).toEqual([])
  })
})
describe('an event about a message still on its way (lxorb/orden-issues#2179)', () => {
  test('waits for the post it names, so the account never meets it first', async () => {
    for (const about of ['edit', 'reply'] as const) {
      const account = new Account()
      const ana = await device(account, 'user:ana')
      const remote = account.remote('user:ana', () => true)
      let slowed = false
      let online = false
      const engine = new ChatEngine(
        ana.cache,
        {
          ...remote,
          post: (chat, events) => {
            if (!online) return Promise.resolve(null)
            if (slowed || !events.some((one) => one.kind === 'post' && one.message === 'm1')) {
              return remote.post(chat, events)
            }
            slowed = true
            const [, ...rest] = events
            return remote
              .post(chat, rest)
              .then((answer) =>
                answer && answer !== 'gone'
                  ? { results: [{ id: 'e1', refused: 'rate' as const }, ...answer.results] }
                  : answer,
              )
          },
        },
        () => 'user:ana',
      )
      engines.push(engine)
      ana.engine.stop()
      await engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'first' })
      await engine.queue(
        CHAT,
        about === 'edit'
          ? { kind: 'edit', id: 'e2', target: 'm1', body: 'first, mended' }
          : { kind: 'post', id: 'e2', message: 'm2', body: 'under it', parent: 'm1' },
      )
      await drained()
      online = true
      await engine.flush(CHAT)
      expect(slowed, about).toBe(true)
      await engine.flush(CHAT)
      await engine.sync(CHAT)
      expect([about, engine.pending(CHAT)]).toEqual([about, []])
      const state = account.messages()
      expect([about, state.get('m1')?.body]).toEqual([about, about === 'edit' ? 'first, mended' : 'first'])
      if (about === 'reply') expect(state.get('m2')?.parent).toBe('m1')
    }
  })
  test('lets go with its post when the reader deletes the post the account refused', async () => {
    const account = new Account()
    const ana = await device(account, 'user:ana')
    await ana.engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'first', parent: 'nowhere' })
    await vi.waitFor(() => expect(ana.engine.pending(CHAT).map((row) => row.refused)).toEqual(['gone']))
    ana.online = false
    await ana.engine.queue(CHAT, { kind: 'edit', id: 'e2', target: 'm1', body: 'first, mended' })
    await ana.engine.discard(CHAT, 'm1')
    expect([ana.engine.pending(CHAT), await ana.cache.outbox()]).toEqual([[], []])
    ana.online = true
    await ana.engine.flush(CHAT)
    expect(account.log).toEqual([])
  })
  test('is not held back by a post the account refused, and gets its own answer', async () => {
    const account = new Account()
    account.place('user:ana', { kind: 'post', id: 'e0', message: 'm1', body: 'first' })
    const ana = await device(account, 'user:ana')
    await settle([ana])
    ana.engine.stop()
    const remote = account.remote('user:ana', () => true)
    let online = false
    const engine = new ChatEngine(
      ana.cache,
      {
        ...remote,
        post: (chat, events) => {
          if (!online) return Promise.resolve(null)
          const refused = events.filter((one) => one.kind === 'post')
          return remote
            .post(
              chat,
              events.filter((one) => one.kind !== 'post'),
            )
            .then((answer) =>
              answer && answer !== 'gone'
                ? {
                    results: [
                      ...refused.map((one) => ({ id: one.id, refused: 'invalid' as const })),
                      ...answer.results,
                    ],
                  }
                : answer,
            )
        },
      },
      () => 'user:ana',
    )
    engines.push(engine)
    await engine.load()
    await engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'first, again' })
    await engine.queue(CHAT, { kind: 'edit', id: 'e2', target: 'm1', body: 'first, mended' })
    await drained()
    online = true
    await engine.flush(CHAT)
    expect(engine.pending(CHAT).map((row) => [row.id, row.refused])).toEqual([['e1', 'invalid']])
    expect(account.messages().get('m1')?.body).toBe('first, mended')
  })
  test('goes once the author’s post of the message was already placed (Send now after the alarm)', async () => {
    const account = new Account()
    account.place('user:ana', { kind: 'post', id: 'e0', message: 'm1', body: 'at nine' })
    const ana = await device(account, 'user:ana')
    ana.online = false
    await ana.engine.queue(CHAT, { kind: 'post', id: 'e1', message: 'm1', body: 'at nine' })
    await ana.engine.queue(CHAT, { kind: 'edit', id: 'e2', target: 'm1', body: 'at nine, mended' })
    await settle([ana])
    expect([ana.engine.pending(CHAT), await ana.cache.outbox()]).toEqual([[], []])
    expect(account.log.map((one) => one.id)).toEqual(['e0', 'e2'])
  })
})

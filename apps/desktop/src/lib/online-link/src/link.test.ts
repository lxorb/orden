import { outFrame, text } from '@orden/online/wire'
import { describe, expect, test } from 'vitest'
import { BEAT_EVERY } from '../../platform/src/backoff'
import { type Heard, Link, type LinkWorld, OPEN_WITHIN, PROBE_WITHIN } from './link'

function fakeWorld(token: string | null = 'tok') {
  const sockets: {
    url: string
    protocols: string[]
    sent: (string | Uint8Array)[]
    open: boolean
    closed: boolean
    buffered: number
    events: { opened(): void; heard(data: string | ArrayBuffer): void; closed(code: number): void }
  }[] = []
  const timers: { ms: number; at: number; run: () => void; cancelled: boolean; ran: boolean }[] = []
  const clock = { now: 0, hidden: false }
  const backs: (() => void)[] = []
  const world: LinkWorld = {
    base: 'https://orden.test',
    token: () => token,
    device: () => Promise.resolve('dev1'),
    socket: (url, protocols, events) => {
      const one = {
        url,
        protocols,
        sent: [] as (string | Uint8Array)[],
        open: false,
        closed: false,
        buffered: 0,
        events,
      }
      sockets.push(one)
      return {
        get open() {
          return one.open
        },
        get buffered() {
          return one.buffered
        },
        send: (data) => void one.sent.push(data),
        close: () => {
          one.closed = true
          one.open = false
        },
      }
    },
    after: (ms, run) => {
      const timer = {
        ms,
        at: clock.now + ms,
        run: () => {
          timer.ran = true
          run()
        },
        cancelled: false,
        ran: false,
      }
      timers.push(timer)
      return () => {
        timer.cancelled = true
      }
    },
    now: () => clock.now,
    hidden: () => clock.hidden,
    watch: (back) => {
      backs.push(back)
      return () => backs.splice(backs.indexOf(back), 1)
    },
  }
  const back = () => {
    for (const one of [...backs]) one()
  }
  return { world, sockets, timers, clock, back, backs }
}
function pass(found: ReturnType<typeof fakeWorld>, ms: number) {
  const until = found.clock.now + ms
  for (;;) {
    const next = waiting(found)
      .filter((one) => one.at <= until)
      .sort((a, b) => a.at - b.at)[0]
    if (!next) break
    found.clock.now = Math.max(found.clock.now, next.at)
    next.run()
  }
  found.clock.now = until
}
const beats = (socket: { sent: (string | Uint8Array)[] }) => socket.sent.filter((one) => one === 'beat').length
const settle = () => new Promise((done) => setTimeout(done, 0))
function waiting(found: ReturnType<typeof fakeWorld>) {
  return found.timers.filter((one) => !one.cancelled && !one.ran)
}
function opened(found: ReturnType<typeof fakeWorld>, at = -1) {
  const socket = found.sockets.at(at)
  if (!socket) throw new Error('no socket')
  socket.open = true
  socket.events.opened()
  return socket
}
function bytes(data: string): ArrayBuffer {
  const frame = outFrame(0, new TextEncoder().encode(data))
  return new Uint8Array(frame).buffer
}
function at(seq: number, data: string): ArrayBuffer {
  const frame = outFrame(seq, new TextEncoder().encode(data))
  return new Uint8Array(frame).buffer
}
describe('the socket to an online session', () => {
  test('opens at the term, with the token and the device, and says hello at its size', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    const link = new Link('t1', found.world, (one) => heard.push(one), 100, 30)
    link.open()
    await settle()
    const socket = opened(found)
    expect(socket.url).toBe('wss://orden.test/v2/online/t1/socket')
    expect(socket.protocols).toEqual(['orden.token.tok', 'orden.device.dev1', 'orden.closes'])
    expect(socket.sent).toEqual([text({ t: 'hello', cols: 100, rows: 30, hold: true })])
    expect(heard).toEqual([{ t: 'open' }])
  })
  test('opens nothing signed out', async () => {
    const found = fakeWorld(null)
    new Link('t1', found.world, () => undefined, 80, 24).open()
    await settle()
    expect(found.sockets).toEqual([])
  })
  test('draws output once, and comes back after a drop asking only for what it missed', async () => {
    const found = fakeWorld()
    const drawn: string[] = []
    const heard: Heard[] = []
    const link = new Link(
      't1',
      found.world,
      (one) => {
        heard.push(one)
        if (one.t === 'out') drawn.push(new TextDecoder().decode(one.data))
      },
      80,
      24,
    )
    link.open()
    await settle()
    const first = opened(found)
    first.events.heard(bytes('hello '))
    first.events.heard(at(6, 'world'))
    first.events.closed(1006)
    expect(heard.at(-1)).toEqual({ t: 'dropped' })
    expect(waiting(found)).toHaveLength(1)
    waiting(found)[0]?.run()
    await settle()
    const second = opened(found)
    expect(second.sent).toEqual([text({ t: 'hello', cols: 80, rows: 24, since: 11, hold: true })])
    second.events.heard(at(6, 'world!'))
    expect(drawn).toEqual(['hello ', 'world', '!'])
  })
  test('held off by another device: Take over, then hello again for what it missed', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    const link = new Link('t1', found.world, (one) => heard.push(one), 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    socket.events.heard(at(0, 'hello'))
    socket.events.heard(text({ t: 'held', by: 'Phone', since: 5, taken: true }))
    expect(heard.at(-1)).toEqual({ t: 'held', by: 'Phone', since: 5, taken: true })
    socket.sent.length = 0
    expect(link.take()).toBe(true)
    socket.events.heard(text({ t: 'hold' }))
    expect(socket.sent).toEqual([text({ t: 'take' }), text({ t: 'hello', cols: 80, rows: 24, since: 5, hold: true })])
  })
  test('closing says it leaves, so the session is free at once', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    link.close()
    expect(socket.sent.at(-1)).toBe(text({ t: 'leave' }))
    expect(socket.closed).toBe(true)
  })
  test('a screen starts the count again at its own offset', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    const link = new Link('t1', found.world, (one) => heard.push(one), 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    socket.events.heard(text({ t: 'screen', seq: 500, cols: 80, rows: 24, data: 'x' }))
    socket.events.heard(at(400, 'old'))
    socket.events.heard(at(500, 'new'))
    expect(heard.filter((one) => one.t === 'out')).toHaveLength(1)
    socket.events.closed(1006)
    waiting(found)[0]?.run()
    await settle()
    expect(opened(found).sent[0]).toBe(text({ t: 'hello', cols: 80, rows: 24, since: 503, hold: true }))
  })
  test('waits for the reader after a refusal that asking again would get again', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    socket.events.heard(text({ t: 'refused', error: 'list' }))
    socket.events.closed(1008)
    expect(waiting(found)).toHaveLength(0)
    link.open()
    await settle()
    expect(found.sockets).toHaveLength(2)
  })
  test('stops for good once its session is gone, and never says it dropped', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    const link = new Link('t1', found.world, (what) => heard.push(what), 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    socket.events.heard(text({ t: 'refused', error: 'gone' }))
    socket.events.closed(4404)
    await settle()
    expect(waiting(found)).toHaveLength(0)
    expect(found.sockets).toHaveLength(1)
    expect(heard.map((one) => one.t)).toEqual(['open', 'refused'])
    expect(link.live).toBe(false)
  })
  test('stops once the door says to sign in, until it is opened again (lxorb/orden-issues#2078)', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    const link = new Link('t1', found.world, (what) => heard.push(what), 80, 24)
    link.open()
    await settle()
    opened(found).events.closed(4401)
    await settle()
    expect(waiting(found)).toHaveLength(0)
    expect(found.sockets).toHaveLength(1)
    expect(heard.map((one) => one.t)).toEqual(['open', 'dropped', 'signedout'])
    link.open()
    await settle()
    expect(found.sockets).toHaveLength(2)
  })
  test('types, sizes, and nothing once closed', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    expect(link.say({ t: 'in', data: 'ls\r' })).toBe(true)
    link.resize(80, 24)
    link.resize(120, 40)
    expect(socket.sent.slice(1)).toEqual([
      text({ t: 'in', data: 'ls\r' }),
      'beat',
      text({ t: 'size', cols: 120, rows: 40 }),
    ])
    link.close()
    expect(socket.closed).toBe(true)
    expect(link.say({ t: 'in', data: 'x' })).toBe(false)
    socket.events.closed(1000)
    expect(waiting(found)).toHaveLength(0)
  })
  test('beats while it is open, and a socket that hears nothing for three beats is made again', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    const link = new Link('t1', found.world, (one) => heard.push(one), 80, 24)
    link.open()
    await settle()
    const first = opened(found)
    for (let beat = 0; beat < 5; beat++) {
      waiting(found)[0]?.run()
      first.events.heard('ok')
    }
    expect(first.sent.filter((one) => one === 'beat')).toHaveLength(5)
    expect(first.closed).toBe(false)
    for (let beat = 0; beat < 3; beat++) waiting(found)[0]?.run()
    expect(first.closed).toBe(true)
    expect(heard.at(-1)).toEqual({ t: 'dropped' })
    waiting(found)[0]?.run()
    await settle()
    expect(found.sockets).toHaveLength(2)
    expect(link.live).toBe(false)
  })
  test('tries at once when the network comes back, rather than waiting out its wait', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    for (let tried = 0; tried < 6; tried++) {
      found.sockets.at(-1)?.events.closed(1006)
      waiting(found)
        .find((one) => one.ms <= 6_500)
        ?.run()
      await settle()
    }
    found.sockets.at(-1)?.events.closed(1006)
    const before = found.sockets.length
    expect(waiting(found).map((one) => one.ms)).toEqual([expect.any(Number)])
    found.back()
    await settle()
    expect(found.sockets).toHaveLength(before + 1)
    expect(waiting(found).map((one) => one.ms)).toEqual([OPEN_WITHIN])
    opened(found)
    expect(link.live).toBe(true)
  })
  test('waits five seconds at most between tries while on screen', async () => {
    const found = fakeWorld()
    new Link('t1', found.world, () => undefined, 80, 24).open()
    await settle()
    const waits: number[] = []
    for (let tried = 0; tried < 10; tried++) {
      found.sockets.at(-1)?.events.closed(1006)
      const retry = waiting(found).find((one) => one.ms !== OPEN_WITHIN)
      if (!retry) throw new Error('no retry')
      waits.push(retry.ms)
      retry.run()
      await settle()
    }
    expect(waits[0]).toBeLessThan(400)
    expect(Math.max(...waits)).toBeLessThanOrEqual(6_500)
  })
  test('waits longer each time a socket is closed as soon as it opens', async () => {
    const found = fakeWorld()
    new Link('t1', found.world, () => undefined, 80, 24).open()
    await settle()
    const waits: number[] = []
    for (let tried = 0; tried < 8; tried++) {
      opened(found).events.closed(1011)
      const retry = waiting(found).find((one) => one.ms !== OPEN_WITHIN && one.ms !== BEAT_EVERY)
      if (!retry) throw new Error('no retry')
      waits.push(retry.ms)
      retry.run()
      await settle()
    }
    expect(Math.max(...waits)).toBeGreaterThan(3_000)
  })
  test('waits its first wait again once a socket has outlived a beat', async () => {
    const found = fakeWorld()
    new Link('t1', found.world, () => undefined, 80, 24).open()
    await settle()
    for (let tried = 0; tried < 5; tried++) {
      opened(found).events.closed(1011)
      waiting(found)
        .find((one) => one.ms !== OPEN_WITHIN && one.ms !== BEAT_EVERY)
        ?.run()
      await settle()
    }
    const kept = opened(found)
    pass(found, BEAT_EVERY)
    kept.events.closed(1011)
    const retry = waiting(found).find((one) => one.ms !== OPEN_WITHIN && one.ms !== BEAT_EVERY)
    expect(retry?.ms).toBeLessThan(400)
  })
  test('gives up on a socket that never opens and makes another', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    new Link('t1', found.world, (one) => heard.push(one), 80, 24).open()
    await settle()
    const stuck = found.sockets[0]
    pass(found, OPEN_WITHIN - 1)
    expect(stuck?.closed).toBe(false)
    pass(found, 1)
    expect(stuck?.closed).toBe(true)
    expect(heard).toEqual([{ t: 'dropped' }])
    pass(found, 1_000)
    await settle()
    expect(found.sockets).toHaveLength(2)
  })
  test('a socket being made on the network that went is made again when it comes back', async () => {
    const found = fakeWorld()
    new Link('t1', found.world, () => undefined, 80, 24).open()
    await settle()
    pass(found, 500)
    found.back()
    expect(found.sockets[0]?.closed).toBe(false)
    pass(found, PROBE_WITHIN)
    found.back()
    await settle()
    expect(found.sockets[0]?.closed).toBe(true)
    expect(found.sockets).toHaveLength(2)
  })
  test('looks at an open socket when the window comes back, and keeps one that answers', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    found.back()
    expect(beats(socket)).toBe(1)
    found.back()
    expect(beats(socket)).toBe(1)
    pass(found, 200)
    socket.events.heard('ok')
    pass(found, PROBE_WITHIN)
    expect(socket.closed).toBe(false)
    expect(link.live).toBe(true)
  })
  test('drops a socket that does not answer a look, and is back at once', async () => {
    const found = fakeWorld()
    const heard: Heard[] = []
    const link = new Link('t1', found.world, (one) => heard.push(one), 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    found.back()
    pass(found, PROBE_WITHIN - 1)
    expect(socket.closed).toBe(false)
    pass(found, 1)
    expect(socket.closed).toBe(true)
    expect(heard.at(-1)).toEqual({ t: 'dropped' })
    pass(found, 400)
    await settle()
    expect(found.sockets).toHaveLength(2)
    expect(link.live).toBe(false)
  })
  test('keys typed into a socket that is gone bring it back within seconds', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    link.say({ t: 'in', data: 'l' })
    link.sayBytes(new Uint8Array([115]))
    expect(beats(socket)).toBe(1)
    socket.events.heard(at(0, 'ls'))
    pass(found, PROBE_WITHIN)
    expect(socket.closed).toBe(false)
    link.say({ t: 'in', data: '\r' })
    pass(found, PROBE_WITHIN)
    expect(socket.closed).toBe(true)
  })
  test('gives a socket still sending a long paste longer to answer', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    socket.buffered = 64 * 1024
    link.say({ t: 'in', data: 'x'.repeat(1000) })
    pass(found, PROBE_WITHIN * 2)
    expect(socket.closed).toBe(false)
    socket.buffered = 0
    pass(found, PROBE_WITHIN)
    expect(socket.closed).toBe(true)
  })
  test('a computer back from sleep looks at its socket at once', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    found.clock.now += 60 * 60_000
    const beat = waiting(found).find((one) => one.ms === BEAT_EVERY)
    beat?.run()
    expect(beats(socket)).toBe(1)
    pass(found, PROBE_WITHIN)
    expect(socket.closed).toBe(true)
    expect(link.live).toBe(false)
  })
  test('stops listening for the network once closed, and a refusal is not undone by it', async () => {
    const found = fakeWorld()
    const link = new Link('t1', found.world, () => undefined, 80, 24)
    link.open()
    await settle()
    const socket = opened(found)
    socket.events.heard(text({ t: 'refused', error: 'list' }))
    socket.events.closed(1008)
    found.back()
    await settle()
    expect(found.sockets).toHaveLength(1)
    link.close()
    expect(found.backs).toHaveLength(0)
  })
})

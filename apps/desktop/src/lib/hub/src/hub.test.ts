import '../../sync-ports'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BEAT_EVERY } from '../../platform/src/backoff'
import { account } from '../../accounts/src/account.svelte'
import { Hub, type HubWorld, type SocketEvents } from './hub.svelte'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse } from '../../../../test/effects/settle'

vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)

interface Opened {
  url: string
  protocols: string[]
  events: SocketEvents
  said: string[]
  open: boolean
  closed: boolean
}
let sockets: Opened[]
let ticks: (() => void)[]
let bus: ((message: unknown) => void)[]
let line: (() => void)[]
function world(overrides: Partial<HubWorld> = {}): HubWorld {
  return {
    socket: (url, protocols, events) => {
      const one: Opened = { url, protocols, events, said: [], open: false, closed: false }
      sockets.push(one)
      return {
        get open() {
          return one.open && !one.closed
        },
        send: (text) => one.said.push(text),
        close: () => {
          one.closed = true
        },
      }
    },
    device: () => Promise.resolve('device-0001'),
    name: () => Promise.resolve('Laptop'),
    channel: () => null,
    elect: (lead) => {
      lead()
    },
    every: (_ms, tick) => {
      ticks.push(tick)
      return () => {
        ticks = ticks.filter((one) => one !== tick)
      }
    },
    ...overrides,
  }
}
async function open(): Promise<Opened> {
  await vi.advanceTimersByTimeAsync(0)
  const socket = sockets.at(-1)
  if (!socket) throw new Error('no socket was opened')
  socket.open = true
  socket.events.opened()
  await vi.advanceTimersByTimeAsync(0)
  return socket
}
beforeEach(() => {
  vi.useFakeTimers()
  sockets = []
  ticks = []
  bus = []
  line = []
})
afterEach(() => {
  vi.useRealTimers()
})
describe('a device’s hub socket', () => {
  test('opens with the session and the device, and says hello with what the device is', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    const socket = await open()
    expect(socket.url).toMatch(/^wss?:\/\/.+\/v2\/hub$/)
    expect(socket.protocols).toEqual(['orden.token.token-1', 'orden.device.device-0001', 'orden.closes'])
    expect(JSON.parse(socket.said[0] ?? '')).toMatchObject({
      t: 'hello',
      device: 'device-0001',
      name: 'Laptop',
      app: 'under test',
    })
    expect(hub.state).toBe('open')
    expect(hub.device).toBe('device-0001')
  })
  test('beats while it is open, on a clock of its own', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    const socket = await open()
    for (const tick of ticks) tick()
    expect(socket.said.at(-1)).toBe('beat')
    expect(ticks).toHaveLength(1)
    expect(BEAT_EVERY * 3).toBeLessThanOrEqual(30_000)
  })
  test('hands each frame to whoever listens for its kind, and to nobody else', async () => {
    const hub = new Hub(world())
    const pokes: unknown[] = []
    const terms: unknown[] = []
    hub.on('poke', (frame) => pokes.push(frame))
    hub.on('terms', (frame) => terms.push(frame))
    hub.follow('token-1')
    const socket = await open()
    socket.events.heard(JSON.stringify({ t: 'poke', space: 's1', seq: 4 }))
    socket.events.heard('ok')
    socket.events.heard('{"t":"poke"}')
    expect(pokes).toEqual([{ t: 'poke', space: 's1', seq: 4 }])
    expect(terms).toEqual([])
  })
  test('sends only while open, and says so', async () => {
    const hub = new Hub(world())
    expect(hub.send({ t: 'active' })).toBe(false)
    hub.follow('token-1')
    const socket = await open()
    expect(hub.send({ t: 'idle' })).toBe(true)
    expect(socket.said.at(-1)).toBe('{"t":"idle"}')
  })
  test('comes back after a drop, and tells whoever holds something to say it again', async () => {
    const hub = new Hub(world())
    const again = vi.fn()
    hub.opened(again)
    hub.follow('token-1')
    const first = await open()
    expect(again).toHaveBeenCalledTimes(1)
    first.events.closed(1006)
    expect(hub.state).toBe('off')
    await vi.advanceTimersByTimeAsync(1_000)
    await open()
    expect(sockets).toHaveLength(2)
    expect(again).toHaveBeenCalledTimes(2)
  })
  test('dropped while the phone has the app in the background, comes back only once the app is', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    const first = await open()
    goesAway()
    first.events.closed(1006)
    await elapse(60 * 60_000)
    expect(sockets).toHaveLength(1)
    comesBack()
    await open()
    expect(sockets).toHaveLength(2)
  })
  test('comes back online by opening a fresh socket, though the old one was never told it dropped (#2321)', async () => {
    const hub = new Hub(world())
    const again = vi.fn()
    hub.opened(again)
    hub.follow('token-1')
    const first = await open()
    expect(again).toHaveBeenCalledTimes(1)
    hub.back()
    expect(first.closed).toBe(true)
    await open()
    expect(sockets).toHaveLength(2)
    expect(again).toHaveBeenCalledTimes(2)
    expect(hub.state).toBe('open')
  })
  test('comes back at once when the network does, without sitting out its wait', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    ;(await open()).events.closed(1006)
    expect(sockets).toHaveLength(1)
    hub.back()
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(2)
  })
  test('does not come back after the account ended the session', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    const socket = await open()
    socket.events.closed(1008)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sockets).toHaveLength(1)
    hub.follow('token-2')
    await open()
    expect(sockets).toHaveLength(2)
  })
  test('asks the account when it is shut out, so a session ended elsewhere signs out here', async () => {
    const asked = vi.spyOn(account, 'recheck').mockResolvedValue(undefined)
    const hub = new Hub(world())
    hub.follow('token-1')
    const socket = await open()
    socket.events.closed(1008)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(sockets).toHaveLength(1)
    asked.mockRestore()
  })
  test('comes back when the account says the session it was shut out of still holds', async () => {
    const asked = vi.spyOn(account, 'recheck').mockResolvedValue(undefined)
    account.token = 'token-1'
    const hub = new Hub(world())
    hub.follow('token-1')
    const socket = await open()
    socket.events.closed(4401)
    await vi.advanceTimersByTimeAsync(5_000)
    await open()
    expect(asked).toHaveBeenCalledTimes(1)
    expect(sockets).toHaveLength(2)
    expect(hub.state).toBe('open')
    account.token = null
    asked.mockRestore()
  })
  test('a door that turns the device away stops it, asks nobody, and only another session opens it again (lxorb/orden-issues#2078)', async () => {
    const asked = vi.spyOn(account, 'recheck').mockResolvedValue(undefined)
    for (const code of [4400, 4403, 4404, 4409]) {
      sockets = []
      const hub = new Hub(world())
      hub.follow('token-1')
      const socket = await open()
      socket.events.closed(code)
      await vi.advanceTimersByTimeAsync(120_000)
      hub.back()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(sockets, String(code)).toHaveLength(1)
      expect(hub.state).toBe('off')
      hub.follow('token-2')
      await open()
      expect(sockets, String(code)).toHaveLength(2)
      hub.follow(null)
    }
    expect(asked).not.toHaveBeenCalled()
    asked.mockRestore()
  })
  test('a door that says to sign in asks the account, and stays shut once the session is gone (lxorb/orden-issues#2078)', async () => {
    account.token = 'token-1'
    const asked = vi.spyOn(account, 'recheck').mockImplementation(() => {
      account.token = null
      return Promise.resolve()
    })
    const hub = new Hub(world())
    hub.follow('token-1')
    const socket = await open()
    socket.events.closed(4401)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(sockets).toHaveLength(1)
    hub.follow(null)
    asked.mockRestore()
  })
  test('a door that never opens is tried again no faster than its wait allows, however long it fails', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    const until = Date.now() + 60_000
    while (Date.now() < until) {
      await vi.advanceTimersByTimeAsync(50)
      const socket = sockets.at(-1)
      if (socket && !socket.closed) {
        socket.closed = true
        socket.events.closed(1006)
      }
    }
    expect(sockets.length).toBeGreaterThan(5)
    expect(sockets.length).toBeLessThanOrEqual(22)
    hub.follow(null)
  })
  test('dropped again and again while the window is in sight, tries again within a few seconds (#2280)', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    for (let turn = 0; turn < 10; turn++) {
      const socket = await open()
      socket.events.closed(1006)
      await vi.advanceTimersByTimeAsync(6_500)
      expect(sockets).toHaveLength(turn + 2)
    }
    hub.follow(null)
  })
  test('waits longer each time it is shut out again while the session still holds', async () => {
    const asked = vi.spyOn(account, 'recheck').mockResolvedValue(undefined)
    account.token = 'token-1'
    const hub = new Hub(world())
    hub.follow('token-1')
    const until = Date.now() + 60_000
    while (Date.now() < until) {
      const socket = sockets.at(-1)
      if (socket && !socket.open) {
        socket.open = true
        socket.events.opened()
        await vi.advanceTimersByTimeAsync(0)
        socket.events.closed(1008)
      }
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(sockets.length).toBeLessThanOrEqual(12)
    expect(asked.mock.calls.length).toBeLessThanOrEqual(12)
    hub.follow(null)
    account.token = null
    asked.mockRestore()
  })
  test('comes back at its first wait once a socket has kept its beat', async () => {
    const asked = vi.spyOn(account, 'recheck').mockResolvedValue(undefined)
    account.token = 'token-1'
    const hub = new Hub(world())
    hub.follow('token-1')
    for (let turn = 0; turn < 4; turn++) {
      const socket = await open()
      socket.events.closed(1008)
      while (sockets.length === turn + 1) await vi.advanceTimersByTimeAsync(100)
    }
    const kept = await open()
    for (const tick of [...ticks]) tick()
    kept.events.heard('ok')
    kept.events.closed(1006)
    await vi.advanceTimersByTimeAsync(600)
    expect(sockets).toHaveLength(6)
    hub.follow(null)
    account.token = null
    asked.mockRestore()
  })
  test('goes with the session', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    const socket = await open()
    hub.follow(null)
    expect(socket.closed).toBe(true)
    expect(hub.state).toBe('off')
    expect(ticks).toHaveLength(0)
  })
})
describe('a hub socket that stops answering', () => {
  test('is given up when it does not open in time, and another is opened', async () => {
    const hub = new Hub(world())
    hub.follow('token-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(9_000)
    expect(sockets[0]?.closed).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sockets[0]?.closed).toBe(true)
    expect(hub.state).toBe('off')
    await vi.advanceTimersByTimeAsync(1_000)
    const again = await open()
    expect(sockets).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(again.closed).toBe(false)
    expect(hub.state).toBe('open')
  })
  test('is dropped once its beats go unanswered, and another is opened', async () => {
    const hub = new Hub(world())
    const again = vi.fn()
    hub.opened(again)
    hub.follow('token-1')
    const socket = await open()
    for (let beat = 0; beat < 10; beat++) {
      for (const tick of [...ticks]) tick()
      socket.events.heard('ok')
    }
    expect(socket.closed).toBe(false)
    for (const tick of [...ticks]) tick()
    for (const tick of [...ticks]) tick()
    expect(socket.closed).toBe(false)
    for (const tick of [...ticks]) tick()
    expect(socket.closed).toBe(true)
    expect(hub.state).toBe('off')
    expect(ticks).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1_000)
    await open()
    expect(sockets).toHaveLength(2)
    expect(again).toHaveBeenCalledTimes(2)
  })
})
describe('two windows', () => {
  function windowed(): HubWorld {
    return world({
      channel: (heard) => {
        bus.push(heard)
        return {
          post: (message) => {
            for (const one of bus) if (one !== heard) one(structuredClone(message))
          },
        }
      },
      elect: (lead) => {
        line.push(lead)
        if (line.length === 1) lead()
      },
    })
  }
  test('keep one socket, and the second speaks and hears through the first', async () => {
    const first = new Hub(windowed())
    const second = new Hub(windowed())
    const terms: unknown[] = []
    second.on('terms', (frame) => terms.push(frame))
    first.follow('token-1')
    second.follow('token-1')
    const socket = await open()
    expect(sockets).toHaveLength(1)
    expect(second.state).toBe('open')
    expect(second.send({ t: 'active' })).toBe(true)
    expect(socket.said.at(-1)).toBe(JSON.stringify({ t: 'active' }))
    socket.events.heard(JSON.stringify({ t: 'terms' }))
    expect(terms).toEqual([{ t: 'terms' }])
  })
  test('the second opens its own the moment the first goes', async () => {
    const first = new Hub(windowed())
    const second = new Hub(windowed())
    first.follow('token-1')
    second.follow('token-1')
    await open()
    line[1]?.()
    await open()
    expect(sockets).toHaveLength(2)
    expect(second.state).toBe('open')
  })
})

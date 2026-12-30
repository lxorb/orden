import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { seeded } from '../../../../test/dice'
import { after, elapse } from '../../../../test/effects/settle'
import { signedIn } from '../../../../test/signed-in'
import { type FakeWebSocket, fakeSockets, newest } from '../../../../test/web-sockets'
import { Line } from '../src/late'

vi.stubGlobal('window', new EventTarget())
const lines: Line[] = []
let made: FakeWebSocket[]
const reached = () => window.dispatchEvent(new Event('online'))
function dialled(
  signIn = signedIn('session'),
  closed: (code: number) => unknown = () => undefined,
  heard = () => undefined as unknown,
) {
  const codes: number[] = []
  const line = new Line(
    { url: 'https://orden.test/v2/hub', signIn, device: 'dev1', offers: ['orden.v2'] },
    {
      opened: () => undefined,
      heard,
      closed: (code) => {
        codes.push(code)
        return closed(code)
      },
    },
  )
  lines.push(line)
  return { line, codes }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  made = fakeSockets()
})
afterEach(() => {
  for (const one of lines.splice(0)) one.close()
  expect(vi.getTimerCount(), 'a closed line leaves no timer').toBe(0)
  vi.useRealTimers()
})
test('offers the session, the device and that it reads why it is closed', () => {
  dialled()
  expect(newest().url).toBe('wss://orden.test/v2/hub')
  expect(newest().protocols).toEqual([
    'orden.token.session',
    'orden.device.dev1',
    'orden.v2',
    'orden.closes',
    'orden.app.under test',
  ])
})
async function answered() {
  const socket = newest().up()
  await elapse(10_000)
  expect(socket.beats).toBe(1)
  return socket
}
test.each(Array.from({ length: 40 }, (_, at) => at + 1))(
  'however the other side goes, a line is never held 30 seconds past its last word, and one that answers is kept (%i)',
  async (seed) => {
    const dice = seeded(seed)
    const { line } = dialled()
    let silentSince = 0
    let patience = 60_000
    for (let step = 0; step < 60; step += 1) {
      const socket = newest()
      const turn = dice.below(6)
      if (socket.readyState === 0 && turn < 4) socket.up()
      else if (line.open && turn === 0) socket.ends(dice.pick([1006, 1011]))
      else if (line.open && turn === 1 && socket.answers) {
        socket.answers = false
        silentSince = Date.now()
      } else if (turn === 2) reached()
      const open = line.open
      await elapse(dice.below(40) * 1000)
      if (open && socket.answers) expect(newest()).toBe(socket)
      if (socket.answered) patience = 60_000
      if (open && !socket.answers) {
        if (Date.now() - silentSince >= (socket.answered ? 30_000 : 15_000 + patience)) expect(socket.gone).toBe(true)
        if (socket.gone && !socket.answered) patience *= 2
      }
      expect(made.filter((one) => !one.gone).length).toBeLessThanOrEqual(1)
    }
  },
)
test.each([
  [40, 1],
  [300, 4],
])('a first frame that takes %i seconds to arrive does arrive, looked at or not', async (seconds, dials) => {
  let got = 0
  const { line } = dialled(undefined, undefined, () => (got += 1))
  for (let second = 0; second < 900 && !got; second += 1) {
    const socket = newest()
    if (!socket.readyState) {
      Object.assign(socket, { answers: false })
      socket.up()
      after(seconds * 1000, () => socket.hears(new ArrayBuffer(8)))
    }
    line.look()
    await elapse(1000)
  }
  expect([got, made.length]).toEqual([1, dials])
})
describe('a line looked at', () => {
  test('is dropped after three seconds without an answer and dialled again', async () => {
    const { line, codes } = dialled()
    const socket = await answered()
    socket.answers = false
    reached()
    line.look()
    expect(socket.beats).toBe(2)
    await elapse(2_999)
    expect(line.open).toBe(true)
    await elapse(1)
    expect(codes).toEqual([4000])
    await elapse(400)
    expect(made).toHaveLength(2)
  })
  test('is given longer while it still sends, and dropped once nothing more goes out', async () => {
    const { line } = dialled()
    const socket = await answered()
    Object.assign(socket, { answers: false, bufferedAmount: 100 })
    line.look()
    await elapse(3_000)
    socket.bufferedAmount = 50
    await elapse(20_000)
    expect(line.open).toBe(true)
    await elapse(20_000)
    expect(socket.gone).toBe(true)
  })
  test('after a sleep is asked at once', async () => {
    const { line } = dialled()
    const socket = await answered()
    socket.answers = false
    vi.setSystemTime(Date.now() + 3_600_000)
    await elapse(13_000)
    expect(socket.gone).toBe(true)
    expect(line.open).toBe(false)
  })
  test('while still being dialled on a network that went, is dialled anew', async () => {
    dialled()
    await elapse(500)
    reached()
    expect(made).toHaveLength(1)
    await elapse(3_000)
    reached()
    expect(made).toHaveLength(2)
    expect(made[0]?.gone).toBe(true)
  })
})
describe('a line that went', () => {
  test('that never opens is given up after ten seconds', async () => {
    const { codes } = dialled()
    await elapse(10_000)
    expect(codes).toEqual([4000])
  })
  test.each([
    ['cut, within seconds', 1006, [250, 500, 1000, 2000, 4000, 5000, 5000]],
    ['closed by the other side, ever later', 1011, [400, 800, 1600, 3200, 6400, 12_800, 20_000, 20_000]],
  ])('is dialled again when it was %s', async (_how, code, waits) => {
    dialled()
    for (const [turn, wait] of waits.entries()) {
      newest().up().ends(code)
      await elapse(wait - 1)
      expect(made).toHaveLength(turn + 1)
      await elapse(1)
      expect(made).toHaveLength(turn + 2)
    }
  })
  test('is dialled at its first wait again once it has answered a beat, and at once when the network is back', async () => {
    dialled()
    for (const wait of [400, 800, 1600, 3200, 6400]) {
      newest().up().ends(1011)
      await elapse(wait)
    }
    newest().up()
    await elapse(10_000)
    newest().ends(1011)
    await elapse(400)
    expect(made).toHaveLength(7)
    newest().ends(1011)
    reached()
    expect(made).toHaveLength(8)
  })
  test('waits for whoever hears it to be done, and rests once the session ended', async () => {
    let done = (): void => undefined
    let session: string | null = 'session'
    const signIn = { ...signedIn('session'), stands: () => session !== null }
    dialled(signIn, () => new Promise<void>((settled) => (done = settled)))
    newest().up().ends(4401)
    await elapse(60_000)
    expect(made).toHaveLength(1)
    done()
    await elapse(1_000)
    expect(made).toHaveLength(2)
    session = null
    newest().ends(4401)
    done()
    await elapse(60_000)
    expect(made).toHaveLength(2)
  })
})

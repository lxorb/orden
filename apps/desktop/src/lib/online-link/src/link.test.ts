import { outFrame, text } from '@orden/online/wire'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../../../test/signed-in'
import { type FakeWebSocket, fakeSockets, newest } from '../../../../test/web-sockets'
import { type Heard, Link } from './link'

let sockets: FakeWebSocket[]
let links: Link[] = []
beforeEach(() => {
  vi.useFakeTimers()
  sockets = fakeSockets()
})
afterEach(() => {
  for (const one of links) one.close()
  links = []
  vi.useRealTimers()
})
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
async function opened(told: (what: Heard) => void = () => undefined) {
  const as = { url: 'https://orden.test', signIn: signedIn('tok'), device: () => Promise.resolve('dev1') }
  const link = new Link('t1', as, told, { cols: 80, rows: 24 })
  links.push(link)
  await pass(0)
  return { link, socket: newest().up() }
}
async function again() {
  const before = sockets.length
  while (sockets.length === before) await pass(100)
  return newest().up()
}
const at = (seq: number, data: string) => outFrame(seq, new TextEncoder().encode(data)).slice().buffer
const hello = (more: object = {}) => text({ t: 'hello', cols: 80, rows: 24, ...more, hold: true })
describe('the socket to an online session', () => {
  test('opens at the term, with the token and the device, and says hello at its size', async () => {
    const heard: Heard[] = []
    const { socket } = await opened((one) => heard.push(one))
    expect(socket.url).toBe('wss://orden.test/v2/online/t1/socket')
    expect(socket.protocols).toEqual(['orden.token.tok', 'orden.device.dev1', 'orden.closes', 'orden.app.under test'])
    expect(socket.sent).toEqual([hello()])
    expect(heard).toEqual([{ t: 'open' }])
  })
  test('draws output once, and comes back after a drop asking only for what it missed', async () => {
    const drawn: string[] = []
    const { socket } = await opened((one) => {
      drawn.push(one.t === 'out' ? new TextDecoder().decode(one.data) : one.t)
    })
    socket.hears(at(0, 'hello '))
    socket.hears(at(6, 'world'))
    socket.ends()
    const second = await again()
    expect(second.said).toEqual([hello({ since: 11 })])
    second.hears(at(6, 'world!'))
    expect(drawn).toEqual(['open', 'hello ', 'world', 'dropped', 'open', '!'])
  })
  test('held off by another device: Take over, then hello again for what it missed', async () => {
    const heard: Heard[] = []
    const { link, socket } = await opened((one) => heard.push(one))
    socket.hears(at(0, 'hello'))
    socket.hears(text({ t: 'held', by: 'Phone', since: 5, taken: true }))
    expect(heard.at(-1)).toEqual({ t: 'held', by: 'Phone', since: 5, taken: true })
    expect(link.take()).toBe(true)
    socket.hears(text({ t: 'hold' }))
    expect(socket.sent.slice(1)).toEqual([text({ t: 'take' }), hello()])
  })
  test('comes back naming the shell it was told of, whether or not it has read of it (lxorb/orden-issues#2935)', async () => {
    const { socket } = await opened()
    socket.hears(text({ t: 'shell', id: 'first' }))
    socket.ends()
    const second = await again()
    expect(second.said).toEqual([hello({ shell: 'first' })])
    second.hears(text({ t: 'screen', seq: 500, cols: 80, rows: 24, data: 'x' }))
    second.ends()
    expect((await again()).said).toEqual([hello({ since: 500, shell: 'first' })])
  })
  test('a screen starts the count again at its own offset', async () => {
    const heard: string[] = []
    const { socket } = await opened((one) => heard.push(one.t))
    socket.hears(text({ t: 'screen', seq: 500, cols: 80, rows: 24, data: 'x' }))
    socket.hears(at(400, 'old'))
    socket.hears(at(500, 'new'))
    expect(heard).toEqual(['open', 'screen', 'out'])
    socket.ends()
    expect((await again()).said).toEqual([hello({ since: 503 })])
  })
  test.each<[string, (socket: FakeWebSocket) => void, string[]]>([
    [
      'its session is gone',
      (socket) => {
        socket.hears(text({ t: 'refused', error: 'gone' }))
        socket.ends(4404)
      },
      ['refused'],
    ],
    ['the door says to sign in (lxorb/orden-issues#2078)', (socket) => socket.ends(4401), ['dropped', 'signedout']],
  ])('stops for good once %s', async (_why, ends, last) => {
    const heard: string[] = []
    const { link, socket } = await opened((one) => heard.push(one.t))
    ends(socket)
    await pass(60_000)
    expect(sockets).toHaveLength(1)
    expect(heard).toEqual(['open', ...last])
    expect(link.say({ t: 'in', data: 'x' })).toBe(false)
  })
  test('one refused for its budget hears the machine wake for another device', async () => {
    const heard: string[] = []
    const { socket } = await opened((one) => heard.push(one.t))
    socket.hears(text({ t: 'refused', error: 'budget' }))
    socket.hears(text({ t: 'machine', state: 'awake' }))
    expect(heard).toEqual(['open', 'refused', 'machine'])
  })
  test('types, sizes, and says it leaves, so the session is free at once', async () => {
    const { link, socket } = await opened()
    expect(link.say({ t: 'in', data: 'ls\r' })).toBe(true)
    link.resize(80, 24)
    link.resize(120, 40)
    link.close()
    expect(socket.said.slice(1)).toEqual([
      text({ t: 'in', data: 'ls\r' }),
      text({ t: 'size', cols: 120, rows: 40 }),
      text({ t: 'leave' }),
    ])
    expect(socket.gone).toBe(true)
    expect(link.say({ t: 'in', data: 'x' })).toBe(false)
  })
  test('keys typed into a socket that is gone bring it back within seconds', async () => {
    const { link, socket } = await opened()
    await pass(10_000)
    link.say({ t: 'in', data: 'l' })
    link.sayBytes(new Uint8Array([115]))
    expect(socket.beats).toBe(2)
    await pass(3_000)
    expect(socket.gone).toBe(false)
    socket.answers = false
    link.sayBytes(new Uint8Array([13]))
    await pass(3_000)
    expect(socket.gone).toBe(true)
  })
})

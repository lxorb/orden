import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../../../test/signed-in'
import { fakeSockets, newest } from '../../../../test/web-sockets'
import { ChatSocket, type Heard } from './socket'

const CHAT = `c_${'c'.repeat(32)}`
function heard(): Heard & { calls: string[] } {
  const calls: string[] = []
  const note =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push(`${name} ${JSON.stringify(args)}`)
  return {
    calls,
    events: note('events'),
    behind: note('behind'),
    typing: note('typing'),
    here: note('here'),
    profile: note('profile'),
    scheduled: note('scheduled'),
    state: note('state'),
    ended: note('ended'),
  }
}
const open: ChatSocket[] = []
function started(device: string | null = null, since = 0) {
  const sockets = fakeSockets()
  const ears = heard()
  const socket = new ChatSocket(CHAT, signedIn('token'), device, () => since, ears)
  open.push(socket)
  return { sockets, ears, socket }
}
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  for (const socket of open.splice(0)) socket.close()
  vi.useRealTimers()
})
describe('a chat’s socket', () => {
  test('says hello with the place held, and hands on what it hears', () => {
    const { sockets, ears } = started('device-0001', 41)
    const [one] = sockets
    expect(one?.protocols).toEqual([
      'orden.token.token',
      'orden.device.device-0001',
      'orden.closes',
      'orden.app.under test',
    ])
    one?.up()
    expect(one?.sent[0]).toBe(JSON.stringify({ t: 'hello', since: 41 }))
    one?.hears(JSON.stringify({ t: 'here', who: ['user:ana'] }))
    one?.hears(JSON.stringify({ t: 'behind', seq: 90_000 }))
    one?.hears('not a frame')
    expect(ears.calls).toEqual(['state [true]', 'here [["user:ana"]]', 'behind [90000]'])
  })
  test('comes back after a drop, and not after the log ends it', () => {
    const { sockets, ears, socket } = started()
    newest().up()
    newest().ends(1006)
    vi.advanceTimersByTime(1_000)
    expect(sockets).toHaveLength(2)
    newest().up()
    newest().ends(1008)
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(2)
    expect(ears.calls.at(-1)).toBe('ended []')
    expect(socket.typing()).toBe(false)
  })
  test('is not dialled again once the server says the session ended', () => {
    const { sockets, ears } = started()
    newest().up()
    newest().ends(4401)
    vi.advanceTimersByTime(60_000)
    expect(sockets).toHaveLength(1)
    expect(ears.calls.at(-1)).toBe('ended []')
  })
  test('is not dialled again once the door turns it away (lxorb/orden-issues#2078)', () => {
    for (const code of [4400, 4403, 4404, 4409]) {
      const { sockets, ears } = started()
      newest().up()
      newest().ends(code)
      vi.advanceTimersByTime(120_000)
      expect(sockets, String(code)).toHaveLength(1)
      expect(ears.calls.at(-1)).toBe('ended []')
    }
  })
})

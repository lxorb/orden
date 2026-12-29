import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { type ClientFrame, outFrame, type ServerFrame } from '@orden/online/wire'
import { withLook } from '../look'
import { elapse } from './settle'
import { typing } from './terminal'

vi.mock('../../src/lib/platform/src/tauri', async (real) => ({
  ...(await real<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  platform: () => 'linux',
  invoke: withLook(() => Promise.resolve(null)),
}))
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
  },
  invoke: () => Promise.resolve(null),
}))
vi.mock('../../src/lib/accounts/src/account.svelte', async (real) => {
  const found = await real<typeof import('../../src/lib/accounts/src/account.svelte')>()
  const me = (await import('../signed-in')).signedIn('token')
  Object.defineProperty(found.account, 'me', { get: () => me })
  Object.defineProperty(found.account, 'token', { get: () => 'token' })
  return found
})
vi.mock('../../src/lib/terminal/src/online/source', async (real) => {
  const found = await real<typeof import('../../src/lib/terminal/src/online/source')>()
  type Made = ConstructorParameters<typeof found.OnlineSource>
  return {
    ...found,
    onlineSource: (path: Made[0], words: Made[1], place: Made[3]) =>
      new found.OnlineSource(path, words, () => Promise.resolve('device'), place, { pages: false, native: false }),
  }
})
const DOOR = 300
class Machine {
  heard = ''
  readonly asked: string[] = []
  printed = 0
  history = 0
  shown = -1
  parked = false
  owed = false
  slow = false
  stirred = 0
  up = true
  state: 'awake' | 'asleep' | 'starting' = 'awake'
  enteredAt = 0
  refuses = 0
  dropsAtDoor = 0
  early = ''
  line: Socket | null = null
  readonly all: Socket[] = []
  say(frame: ServerFrame) {
    if (this.line?.entered) this.line.hears(JSON.stringify(frame))
  }
  print(text: string) {
    if (this.state !== 'awake' || !this.up) return
    const data = new TextEncoder().encode(text)
    if (this.line?.entered && this.line.greeted && !this.parked && !this.owed) {
      this.line.hears(new Uint8Array(outFrame(this.printed, data)).buffer)
    }
    this.printed += data.length
  }
  enter() {
    const { line } = this
    if (!line || line.entered || line.readyState !== 1) return
    line.entered = true
    this.parked = false
    this.enteredAt = Date.now()
    this.say({ t: 'role', type: true })
    if (this.state === 'awake' && this.slow) this.say({ t: 'machine', state: 'starting' })
    this.say({ t: 'machine', state: this.state })
    if (this.state === 'awake' && !this.up) this.say({ t: 'link', up: false })
    for (const one of line.unheard.splice(0)) this.hears(one)
  }
  hears(frame: ClientFrame) {
    if (frame.t === 'hello') {
      if (frame.since !== this.printed) this.draw()
      if (this.line) this.line.greeted = true
      if (this.state === 'asleep') this.wakes()
    }
    if (frame.t === 'start' || frame.t === 'take') this.asked.push(frame.t)
    if (frame.t === 'take' && this.parked) {
      this.parked = false
      this.say({ t: 'hold' })
    }
    if (frame.t !== 'in' || this.parked) return
    this.early += frame.data
    if (this.state === 'asleep') this.wakes()
    this.flush()
  }
  draw() {
    this.owed = this.state !== 'awake' || !this.up || this.slow || this.parked
    if (this.owed) return
    this.shown = this.history
    this.say({ t: 'screen', seq: this.printed, cols: 80, rows: 24, data: '$ ' })
  }
  late(slow: boolean) {
    this.slow = slow
    if (this.owed) this.draw()
  }
  hold() {
    if (this.state !== 'awake' || !this.up || !this.line?.entered) return
    this.parked = true
    this.say({ t: 'held', by: 'Phone', since: 0, taken: true })
  }
  wakes() {
    this.stirred = Date.now()
    this.state = 'starting'
    this.say({ t: 'machine', state: 'starting' })
  }
  awake() {
    if (this.state !== 'starting') return
    this.state = 'awake'
    this.history += 1
    this.printed = 2
    if (this.line) this.line.greeted = false
    this.say({ t: 'machine', state: 'awake' })
    this.flush()
  }
  sleeps() {
    if (this.state !== 'awake' || !this.up) return
    this.state = 'asleep'
    this.say({ t: 'machine', state: 'asleep' })
  }
  link(up: boolean) {
    if (this.up === up || this.state !== 'awake') return
    this.up = up
    if (!up) this.stirred = Date.now()
    this.say({ t: 'link', up })
    if (this.owed) this.draw()
    this.flush()
  }
  private flush() {
    if (this.state !== 'awake' || !this.up) return
    this.heard += this.early
    this.early = ''
  }
}
let far = new Machine()
class Socket {
  static readonly OPEN = 1
  readyState = 0
  bufferedAmount = 0
  binaryType = ''
  entered = false
  greeted = false
  readonly unheard: ClientFrame[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  constructor() {
    far.all.push(this)
    setTimeout(() => {
      if (this.readyState !== 0) return
      if (far.refuses > 0) {
        far.refuses -= 1
        this.shut(1006)
        return
      }
      this.readyState = 1
      far.line = this
      this.onopen?.()
      if (far.dropsAtDoor > 0) {
        far.dropsAtDoor -= 1
        setTimeout(() => this.shut(1012), DOOR)
      } else setTimeout(() => far.enter(), DOOR)
    }, 10)
  }
  hears(data: unknown) {
    this.onmessage?.({ data })
  }
  send(data: string | Uint8Array) {
    if (this.readyState !== 1) throw new Error('closed')
    if (data === 'beat') {
      if (this.entered) this.hears('ok')
      return
    }
    if (typeof data !== 'string') return
    const frame = JSON.parse(data) as ClientFrame
    if (!this.entered) this.unheard.push(frame)
    else if (far.line === this) far.hears(frame)
  }
  shut(code: number) {
    if (this.readyState === 3) return
    this.readyState = 3
    if (far.line === this) far.line = null
    this.onclose?.({ code })
  }
  close() {
    this.readyState = 3
    if (far.line === this) far.line = null
  }
}
vi.stubGlobal('WebSocket', Socket)
const { workspace } = await import('../../src/lib/workspace/src/api')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { shellRunning } = await import('../../src/lib/terminal/src/api')
const { statusLine } = await import('../../src/lib/terminal/src/online/arrival.svelte')
let place: HTMLElement
beforeEach(() => {
  far = new Machine()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/home/emil' }])
  workspace.activeSpaceId = 's'
  place = document.createElement('div')
  document.body.append(place)
})
afterEach(() => {
  workspace.tabs = []
  flushSync()
  place.remove()
  vi.useRealTimers()
})
async function live() {
  const tab = workspace.openUnsaved('terminal', '{"v":1,"machine":"m_1","session":"s_1"}\n', 'Terminal')
  const session = sessionOf(tab)
  void session.attach(place, false)
  for (let turn = 0; turn < 200 && !session.live; turn++) await elapse(50)
  expect(session.live).toBe(true)
  return session
}
const line = (session: Awaited<ReturnType<typeof live>>) => (session.status ? statusLine(session.status) : null)
test('a relink keeps the screen, says nothing, and sends what was typed once it is back', async () => {
  const session = await live()
  far.link(false)
  typing('ls\r')
  await elapse(1000)
  expect([line(session), far.heard, far.early]).toEqual([null, '', ''])
  far.link(true)
  await elapse(0)
  expect([line(session), session.live, far.heard]).toEqual([null, true, 'ls\r'])
})
test('what was typed while the link was down is sent once Reconnect has brought the screen back', async () => {
  const session = await live()
  far.link(false)
  typing('ls\r')
  far.up = true
  session.reconnect()
  await elapse(1000)
  expect(far.heard).toBe('ls\r')
})
test('an older server\'s "starting" for a relink is held the same, and never shown', async () => {
  const session = await live()
  far.say({ t: 'machine', state: 'starting' })
  typing('pwd\r')
  await elapse(1000)
  expect([line(session), far.heard]).toEqual([null, ''])
  far.say({ t: 'machine', state: 'awake' })
  await elapse(0)
  expect([line(session), session.live, far.heard]).toEqual([null, true, 'pwd\r'])
})
test('a relink that lasts says Connecting, not Starting machine, and the screen comes back', async () => {
  const session = await live()
  far.link(false)
  await elapse(4000)
  expect(line(session)).toBeNull()
  await elapse(1500)
  expect(line(session)).toBe('Connecting…')
  far.link(true)
  await elapse(0)
  expect([line(session), session.live]).toEqual([null, true])
})
test('a machine that really restarts says Starting machine once it is plain it is one', async () => {
  const session = await live()
  far.link(false)
  far.say({ t: 'machine', state: 'starting' })
  await elapse(5500)
  expect(line(session)).toBe('Starting machine…')
})
test('a machine that restarted is live only once its screen has come', async () => {
  const session = await live()
  far.wakes()
  await elapse(5500)
  expect(line(session)).toBe('Starting machine…')
  far.slow = true
  far.awake()
  await elapse(1000)
  expect([line(session), session.live]).toEqual(['Restoring…', false])
  far.late(false)
  await elapse(0)
  expect([line(session), session.live]).toEqual([null, true])
})
test('a machine that restarted within the grace is not live for longer than that without its screen', async () => {
  const session = await live()
  far.wakes()
  await elapse(3000)
  far.late(true)
  far.awake()
  await elapse(2500)
  expect([line(session), session.live]).toEqual(['Restoring…', false])
  far.late(false)
  await elapse(0)
  expect([line(session), session.live]).toEqual([null, true])
})
test('what was typed long before is not run once the line is back', async () => {
  const session = await live()
  far.refuses = 100_000
  far.line?.shut(1006)
  typing('rm -rf old\r')
  await elapse(4 * 60_000)
  typing('ls ')
  await elapse(2 * 60_000)
  typing('new\r')
  await elapse(2 * 60_000)
  far.refuses = 0
  await elapse(30_000)
  expect([far.heard, line(session)]).toEqual(['ls new\r', null])
})
test('signed out elsewhere, it says at once to sign in (lxorb/orden-issues#2877)', async () => {
  const session = await live()
  far.line?.shut(4401)
  await elapse(0)
  expect(line(session)).toBe('Sign in to use an online terminal')
})
test('a shell that ended offers Restart, until it prints again, whoever started it', async () => {
  const session = await live()
  far.say({ t: 'ended', code: 0 })
  expect(line(session)).toBe('Restart')
  typing('\r')
  expect(far.asked).toEqual([])
  await elapse(1000)
  typing('\r')
  expect(far.asked).toEqual(['start'])
  expect(line(session)).toBeNull()
  far.say({ t: 'ended', code: 0 })
  far.print('$')
  expect(line(session)).toBeNull()
  typing('ls')
  await elapse(0)
  expect(far.heard).toBe('ls')
})
test('a session is ended once its shell exits or its machine says it is gone, and not while it runs', async () => {
  const session = await live()
  const { id } = session.tab
  const states = () => [shellRunning(id), session.finished]
  expect(states()).toEqual([true, false])
  far.say({ t: 'ended', code: 0 })
  expect(states()).toEqual([true, true])
  far.print('$')
  expect(states()).toEqual([true, false])
  far.say({ t: 'refused', error: 'gone' })
  expect(states()).toEqual([false, true])
})
test('a shell that ended offers no Restart to somebody who may only watch', async () => {
  const session = await live()
  far.say({ t: 'role', type: false })
  far.say({ t: 'ended', code: 0 })
  expect(line(session)).toBeNull()
})
test('the Enter of a line being typed as another device takes over does not take it back', async () => {
  await live()
  typing('ls')
  far.say({ t: 'held', by: 'Phone', since: 0, taken: true })
  typing('\r')
  expect(far.asked).toEqual([])
  await elapse(1000)
  typing('\r')
  expect(far.asked).toEqual(['take'])
})
function dice(seed: number) {
  let at = seed
  return (below: number) => {
    at = (Math.imul(at ^ (at >>> 15), 1 | at) + 0x6d2b79f5) | 0
    return (((at ^ (at >>> 14)) >>> 0) % 100_003) % below
  }
}
const MANY = Number(process.env.WALK_MANY ?? 30)
const STEPS = Number(process.env.WALK_STEPS ?? 40)
const ONLY = process.env.WALK_SEED
async function walk(seed: number) {
  const roll = dice(seed * 7919 + 1)
  vi.setSystemTime(1_800_000_000_000 + roll(1000))
  const session = await live()
  let typed = ''
  let downSince = Date.now()
  const did: string[] = []
  const steps: Record<string, () => void> = {
    type: () => {
      const word = `<${String(typed.length)}>`
      typed += word
      typing(word)
    },
    paste: () => {
      const word = `[${'x'.repeat(5000 + roll(40_000))}${String(typed.length)}]`
      typed += word
      typing(word)
    },
    cut: () => far.line?.shut(1006),
    refuse: () => {
      far.refuses = 1 + roll(6)
      far.line?.shut(1006)
    },
    restart: () => {
      far.dropsAtDoor = 1 + roll(4)
      far.line?.shut(1012)
    },
    sleep: () => far.sleeps(),
    awake: () => far.awake(),
    down: () => far.link(false),
    up: () => far.link(true),
    print: () => far.print('ok\r\n'),
    late: () => far.late(!far.slow),
    held: () => {
      if (far.heard === typed) far.hold()
    },
  }
  const names = [...Object.keys(steps), 'type', 'type', 'paste', 'up', 'awake']
  for (let step = 0; step < STEPS; step++) {
    const name = names[roll(names.length)] ?? 'type'
    did.push(name)
    const stuck = session.status && ('failed' in session.status || 'held' in session.status)
    if (stuck && (name === 'type' || name === 'paste')) session.retry()
    else steps[name]?.()
    await elapse([0, 5, 30, 400, 7000][roll(5)] ?? 0)
    downSince = far.up ? Date.now() : downSince
    const why = `seed ${String(seed)}: ${did.join(' ')}`
    expect(!far.line && session.status === null, `${why}: looks live without a line`).toBe(false)
    expect(
      Date.now() - Math.max(downSince, far.enteredAt) > 5500 && session.status === null,
      `${why}: hides a lost machine`,
    ).toBe(false)
    const stale =
      far.line?.entered &&
      far.up &&
      far.state === 'awake' &&
      far.shown !== far.history &&
      Date.now() - far.stirred > 5500
    expect(stale && session.status === null, `${why}: shows an old screen as live`).toBeFalsy()
    expect(typed.startsWith(far.heard), `${why}: heard ${far.heard.slice(-60)}`).toBe(true)
  }
  Object.assign(far, { refuses: 0, dropsAtDoor: 0 })
  far.late(false)
  far.link(true)
  far.awake()
  await elapse(30_000)
  if (session.status && ('failed' in session.status || 'held' in session.status)) session.retry()
  await elapse(5000)
  far.awake()
  await elapse(20_000)
  flushSync()
  const why = `seed ${String(seed)}: ${did.join(' ')}`
  expect(session.status && Object.values(session.status), why).toBeNull()
  expect(far.heard === typed, `${why}: heard ${String(far.heard.length)} of ${String(typed.length)}`).toBe(true)
  workspace.tabs = []
  flushSync()
}
test('whatever the line does, every key reaches the shell once, in order, and a lost line is never shown as live', async () => {
  for (const seed of ONLY ? [Number(ONLY)] : Array.from({ length: MANY }, (_, at) => at + 1)) {
    far = new Machine()
    await walk(seed)
  }
}, 600_000)

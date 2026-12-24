import type { ClientFrame, Key, MachineFrame, OrdendFrame, ServerFrame } from '@orden/online/wire'
import { BEAT, BEAT_ANSWER } from '@orden/sync-core'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Counting } from '../../machine/src/counting'
import { fromApp } from './engine-kit'
import { signIn, type TestEnv, testEnv } from './harness'
import { again, doorway, join, machine, type MachineSocket, type Running, say } from './machine-fakes'

interface Queue {
  push(data: string, binary?: boolean): void
  told(shell: { is: 'plain' } | { is: 'awaited' } | { is: 'named'; id: string }): void
  took(line: string, n: number): void
  back(line: string, n: number): void
  send(): Promise<void>
}
interface Page {
  close(): void
  say(frame: ClientFrame): boolean
}
type Heard = ServerFrame | { t: 'open' | 'dropped' | 'signedout' } | { t: 'out'; data: Uint8Array }
interface Socket {
  readyState: number
  readonly bufferedAmount: number
  onopen: (() => void) | null
  onmessage: ((said: { data: unknown }) => void) | null
  onclose: ((why: { code: number }) => void) | null
  send(data: string): void
  close(): void
}
interface Parts {
  after: (ms: number, run: () => void) => () => void
  elapse: (ms: number) => Promise<void>
  Typing: new (line: object) => Queue
  Link: new (term: string, to: object, heard: (what: Heard) => void, size: { cols: number; rows: number }) => Page
}
const { Typing, Link, after, elapse } = await fromApp<Parts>(
  'terminal/src/typing.ts',
  'online-link/src/link.ts',
  '../../test/effects/settle.ts',
)
const SESSION = 'session-1'
const NEWER = ['shell', 'took', 'back']
let env: TestEnv
let user: string
beforeEach(() => {
  vi.useFakeTimers()
})
async function fresh() {
  vi.setSystemTime(Date.UTC(2026, 9, 5, 12))
  env = testEnv({ MACHINES: doorway().MACHINES })
  await signIn(env, 'owner@example.com')
  user = (env.db.prepare('select id from users').get() as { id: string }).id
  env.db.exec(`update online_service set value = 'on' where key = 'online';
    update users set online = 1;
    insert into spaces (id, user_id, name, created_at, updated_at, blog_enabled) values ('space-1', '${user}', 'Team', 1, 1, 0);
    insert into notes (id, space_id, path, seq, updated_at, size, hash) values ('term-1', 'space-1', 'Build.term', 1, 1, 0, 'h');
    insert into machines (id, user_id, created_at) values ('m_1', '${user}', 1);
    insert into term_sessions (term, machine, session, user_id, created_at) values ('term-1', 'm_1', '${SESSION}', '${user}', 1)`)
}
afterEach(() => {
  vi.useRealTimers()
})
function dice(seed: number) {
  let at = seed
  return (below: number) => {
    at = (Math.imul(at ^ (at >>> 15), 1 | at) + 0x6d2b79f5) | 0
    return (((at ^ (at >>> 14)) >>> 0) % 100_003) % below
  }
}
const hung: unknown = new Proxy(() => hung, {
  get: (_, name) => (name === 'then' ? () => undefined : name === Symbol.iterator ? () => [].values() : hung),
})
function living<T extends object>(alive: () => boolean, thing: T): T {
  return new Proxy(thing, {
    get(target, name) {
      if (!alive()) return hung
      const value: unknown = Reflect.get(target, name)
      if (typeof value === 'function') return (...said: unknown[]) => Reflect.apply(value, target, said) as unknown
      return name === 'storage' || name === 'DB' ? living(alive, value as object) : value
    },
  })
}
interface Versions {
  page: boolean
  machine: boolean
}
function wire(late: () => number) {
  const going: (() => void)[] = []
  let dead = false
  return {
    carry(run: () => void) {
      going.push(run)
      after(late(), () => {
        const first = going.shift()
        if (!dead) first?.()
      })
    },
    die: () => (dead = true),
  }
}
class Shells {
  private shell: { id: string; counting: Counting } | null = null
  private made = 0
  private printed = 0
  heard: string[] = []
  link: { say(frame: OrdendFrame): void } | null = null
  constructor(private readonly newer: boolean) {}
  private say(frame: OrdendFrame) {
    if (this.newer || !NEWER.includes(frame.t)) this.link?.say(frame)
  }
  private name() {
    if (this.shell) this.say({ t: 'shell', session: SESSION, id: this.shell.id })
  }
  attached(link: { say(frame: OrdendFrame): void }) {
    this.link = link
    this.name()
  }
  dies() {
    this.shell = null
    this.printed = 0
  }
  private prints(text: string) {
    this.say({ t: 'out', session: SESSION, seq: this.printed, data: new TextEncoder().encode(text) })
    this.printed += text.length
  }
  exits() {
    if (!this.shell) return
    this.shell = null
    this.say({ t: 'ended', session: SESSION, code: 0 })
  }
  hears(frame: MachineFrame) {
    if (frame.t === 'open' && !frame.watching) {
      const fresh = this.shell === null
      this.shell ??= { id: `shell-${String(++this.made)}`, counting: new Counting() }
      this.name()
      if (fresh) this.prints('$ ')
    } else if (frame.t === 'sleep') this.say({ t: 'saved' })
    else if (frame.t === 'ping') this.say({ t: 'pong' })
    else if (frame.t === 'want' && this.printed > 0)
      this.say({ t: 'screen', session: SESSION, seq: this.printed, cols: 80, rows: 24, data: '$ ' })
    else if (frame.t === 'in' && this.shell) this.types(frame, this.shell)
  }
  private types(frame: Extract<MachineFrame, { t: 'in' }>, shell: NonNullable<Shells['shell']>) {
    const type = () => {
      this.heard.push(new TextDecoder().decode(frame.data))
      this.prints('.')
    }
    if (!this.newer || !frame.key) {
      type()
      return
    }
    if (frame.key.shell !== shell.id) return
    const took = shell.counting.typed(frame.key, type)
    if (took) this.say({ t: 'took', session: SESSION, ...took })
  }
}
async function world(seed: number, versions: Versions) {
  const roll = dice(seed * 7919)
  const lateness = dice(seed * 104_729)
  const chance = dice(seed * 1_299_709)
  vi.spyOn(Math, 'random').mockImplementation(() => chance(1000) / 1000)
  const late = () => 1 + lateness(80)
  let running: Running = await machine(env, 'm_1', user)
  const { host, state } = running
  const all = state.getWebSockets.bind(state)
  Object.assign(state, { getWebSockets: (tag?: string) => all(tag).filter((one) => one.readyState === 1) })
  const trace: string[] = []
  const shells = new Shells(versions.machine)
  let life = 0
  const live = () => {
    const mine = ++life
    const alive = () => life === mine
    running = again(running, env, (part) => living(alive, part))
  }
  const slow: (() => void)[] = []
  const goOn = () => {
    for (const settle of slow.splice(0)) settle()
  }
  const snapshot = host.snapshot.bind(host)
  vi.spyOn(host, 'snapshot').mockImplementation(async () => {
    const taken = await snapshot()
    await new Promise<void>((settle) => slow.push(settle))
    return taken
  })
  const stop = host.stop.bind(host)
  vi.spyOn(host, 'stop').mockImplementation(() => {
    shells.dies()
    host.link_?.close()
    return stop()
  })
  let asked = true
  let unasked = 0
  let dieLink = (): void => undefined
  const link = host.link.bind(host)
  vi.spyOn(host, 'link').mockImplementation(async () => {
    const made = await link()
    const near = host.link_
    if (!near) return made
    near.onSleep = null
    near.silent = true
    const [there, back] = [wire(late), wire(late)]
    asked = true
    near.onSent = (frame) => {
      if (frame.t === 'open' && !asked) unasked += 1
      if (frame.t !== 'ping') trace.push(`${String(Date.now() % 1e7)}      => ${JSON.stringify(frame).slice(0, 60)}`)
      there.carry(() => {
        if (!near.closed) shells.hears(frame)
      })
    }
    trace.push(`${String(Date.now() % 1e7)}      linked`)
    shells.attached({
      say: (frame) => {
        back.carry(() => {
          if (near.closed) return
          if (frame.t === 'ended') asked = false
          near.say(frame)
        })
      },
    })
    dieLink = () => {
      there.die()
      back.die()
    }
    return made
  })
  const lost: number[] = []
  let words: string[] = []
  let line: 'closed' | 'open' | 'starting' | 'here' = 'closed'
  let up = true
  let ended = false
  let landed = false
  let source: object | null = null
  const queue = new Typing({
    get source() {
      return source
    },
    spawning: Promise.resolve(),
    get takes() {
      if (ended) return 'never'
      return line === 'here' && up ? 'now' : 'later'
    },
    lost: () => lost.push(words.length),
  })
  let far: { socket: MachineSocket; cut(code: number): void; die(): void } | null = null
  vi.stubGlobal(
    'WebSocket',
    Object.assign(
      function () {
        return dialled()
      },
      { OPEN: 1 },
    ),
  )
  const page = new Link(
    SESSION,
    {
      url: 'https://sync.invalid',
      signIn: { stands: () => true, lend: (use: (token: string) => unknown) => use('token') },
      device: () => Promise.resolve('device'),
    },
    (what) => {
      trace.push(`${String(Date.now() % 1e7)} ${JSON.stringify(what).slice(0, 90)}`)
      const lands = what.t === 'screen' || (what.t === 'out' && !landed)
      if (what.t === 'screen' || what.t === 'out') [ended, landed] = [false, true]
      if (what.t === 'open') line = 'open'
      else if (what.t === 'dropped') [line, landed] = ['closed', false]
      else if (what.t === 'ended') ended = true
      else if (what.t === 'machine') {
        line = what.state === 'starting' ? 'starting' : 'here'
        up = true
      } else if (what.t === 'link') up = what.up
      else if (what.t === 'role') queue.told({ is: what.keys ? 'awaited' : 'plain' })
      else if (what.t === 'shell') queue.told(what.id === null ? { is: 'plain' } : { is: 'named', id: what.id })
      else if (what.t === 'took') queue.took(what.line, what.n)
      else if (what.t === 'back') queue.back(what.line, what.n)
      if (lands || ['machine', 'link', 'ended'].includes(what.t)) void queue.send()
    },
    { cols: 80, rows: 24 },
  )
  const MOST = 4
  source = {
    piece: (data: string) => data.slice(0, MOST),
    write: async (data: string, _binary: boolean, key?: Key) => {
      trace.push(`${String(Date.now() % 1e7)} -> ${data} ${JSON.stringify(key)}`)
      const said = page.say({ t: 'in', data, ...(key ? { key } : {}) })
      if (said) await new Promise((settle) => after(1 + lateness(12), () => settle(undefined)))
      return said
    },
    wake: () => page.say({ t: 'wake' }),
  }
  function older(frame: Record<string, unknown>): string | null {
    if (versions.page) return JSON.stringify(frame)
    if (frame.t === 'wake' || NEWER.includes(String(frame.t))) return null
    return JSON.stringify({ ...frame, key: undefined, raw: undefined, shell: undefined, keys: undefined })
  }
  function dialled(): Socket {
    const [there, back] = [wire(late), wire(late)]
    let gone = false
    let entered: MachineSocket | null = null
    const shut = (code: number) => {
      if (gone) return
      socket.close()
      socket.onclose?.({ code })
    }
    let joined: Promise<MachineSocket> | null = null
    after(late(), () => {
      if (gone) return
      socket.readyState = 1
      socket.onopen?.()
      joined = join(running, { who: user, owns: true, role: 'owner' }, 'yes', (made) => {
        entered = made
        if (gone) made.readyState = 3
        made.onSaid = (data) => {
          const said = typeof data === 'string' ? older(JSON.parse(data) as Record<string, unknown>) : data
          if (said === null) return
          back.carry(() => {
            if (!gone) socket.onmessage?.({ data: typeof said === 'string' ? said : said.slice().buffer })
          })
        }
        far = {
          socket: made,
          cut: shut,
          die: () => {
            there.die()
            back.die()
          },
        }
      })
    })
    const socket: Socket = {
      readyState: 0,
      bufferedAmount: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      send(data) {
        there.carry(() => {
          void joined?.then((made) => {
            if (gone) return
            if (data === BEAT) {
              back.carry(() => {
                if (!gone) socket.onmessage?.({ data: BEAT_ANSWER })
              })
              return
            }
            const frame = older(JSON.parse(data) as Record<string, unknown>)
            if (frame === null) return
            if (/"t":"(hello|start)"/.test(frame)) asked = true
            void say(running, made, frame)
          })
        })
      },
      close() {
        gone = true
        socket.readyState = 3
        if (entered) entered.readyState = 3
      },
    }
    return socket
  }
  const type = (more = roll(4) === 0 ? 9 : 0) => {
    const word = `<${String(words.length)}>${'x'.repeat(more)};`
    queue.push(word)
    words = [...words, word]
  }
  const steps: Record<string, () => void> = {
    type: () => {
      type()
    },
    paste: () => {
      type(versions.page && versions.machine ? 900 : 9)
    },
    cutPage: () => far?.cut(1006),
    dropPage: () => far?.die(),
    cutLink: () => host.link_?.close(),
    dropLink: () => dieLink(),
    crash: () => {
      shells.dies()
      host.link_?.close()
    },
    exits: () => {
      shells.exits()
    },
    restarted: () => {
      if (ended && far) {
        asked = true
        void say(running, far.socket, { t: 'start' })
      }
    },
    sleep: () => void running.machine.sleep('idle'),
    goOn,
    noRoom: () => (host.failStart = true),
    noLink: () => (host.failLinks = 1),
    evicted: () => {
      life += 1
      host.link_?.close()
      far?.cut(1006)
      live()
    },
    wait: () => vi.setSystemTime(Date.now() + (roll(3) === 0 ? 4 * 60_000 : 30_000)),
  }
  live()
  await elapse(1000)
  goOn()
  const words_ = () => words
  return {
    trace,
    roll,
    steps,
    type,
    shells,
    host,
    lost,
    unasked: () => unasked,
    goOn,
    words: words_,
    end: () => {
      page.close()
      life += 1
    },
  }
}
type World = Awaited<ReturnType<typeof world>>
function checked({ shells, lost, words, unasked }: World, why: string, whole: boolean, done: boolean) {
  const said =
    shells.heard
      .join('')
      .match(/<\d+>x*;|[^;]*$/g)
      ?.filter((one) => one !== '') ?? []
  const seen = said.filter((one) => one.endsWith(';'))
  const places = seen.map((one) => words().indexOf(one))
  if (!whole) return
  expect(unasked(), `${why}: a shell that ended was started again, and nobody asked`).toBe(0)
  expect(places.includes(-1), `${why}: heard ${shells.heard.join('')}`).toBe(false)
  expect(places, `${why}: twice or out of order: ${shells.heard.join('')}`).toEqual(
    [...new Set(places)].sort((a, b) => a - b),
  )
  const missing = words().flatMap((_, place) => (places.includes(place) ? [] : [place]))
  for (const place of missing) {
    const told = lost.find((count) => count > place)
    const after = places.filter((one) => one > place && one < (told ?? Infinity))
    expect(after, `${why}: ${String(place)} is missing, and later ones were typed`).toEqual([])
    if (done) expect(told, `${why}: ${String(place)} is missing, and nobody was told`).toBeDefined()
  }
}
const SET = (process as unknown as { env: Record<string, string | undefined> }).env
const SEEDS = Number(SET.WALK_MANY ?? 12)
const STEPS = Number(SET.WALK_STEPS ?? 40)
const only = SET.WALK_SEED
async function walk(seed: number, versions: Versions) {
  const at = await world(seed, versions)
  const { roll, steps, host, goOn, type, shells, words, lost } = at
  const names = [...Object.keys(steps), 'type', 'type', 'type', 'type', 'type']
  const did: string[] = []
  const why = () =>
    `seed ${String(seed)} ${JSON.stringify(versions)}: ${did.join(' ')}${only ? `\n${at.trace.slice(-90).join('\n')}\n` : ''}`
  const whole = versions.page && versions.machine
  for (let step = 0; step < STEPS; step++) {
    const name = names[roll(names.length)] ?? 'type'
    did.push(name)
    at.trace.push(`${String(Date.now() % 1e7)} == ${name} heard ${shells.heard.join('')}`)
    steps[name]?.()
    await elapse([0, 1, 30, 200, 3000][roll(5)] ?? 0)
    checked(at, why(), whole, false)
  }
  Object.assign(host, { failStart: false, failLinks: 0 })
  for (let turn = 0; turn < 20; turn++) {
    await elapse(30_000)
    goOn()
  }
  for (let ending = 0; ending < 2; ending++) {
    steps.restarted?.()
    type()
    await elapse(5000)
    goOn()
  }
  const before = lost.length
  type()
  for (let turn = 0; turn < 5; turn++) {
    await elapse(2000)
    goOn()
  }
  checked(at, why(), whole, true)
  expect(shells.heard.join('').endsWith(words().at(-1) ?? ''), `${why()}: the last is not heard`).toBe(true)
  expect(lost.length, `${why()}: told of a loss while all is well`).toBe(before)
  at.end()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllTimers()
}
test.each([
  { page: true, machine: true },
  { page: true, machine: false },
  { page: false, machine: true },
  { page: false, machine: false },
])(
  'a key is typed once and in order, or the window says it was not: %o',
  async (versions) => {
    for (const seed of only ? [Number(only)] : Array.from({ length: SEEDS }, (_, at) => at + 1)) {
      await fresh()
      await walk(seed, versions)
      env.close()
    }
  },
  600_000,
)
test('a key sent twice and given back once may have been typed, and is not typed into another shell', async () => {
  const written: Key[] = []
  let lost = 0
  const queue = new Typing({
    source: {
      write: (_data: string, _binary: boolean, key: Key) => {
        written.push(key)
        return Promise.resolve(true)
      },
    },
    spawning: Promise.resolve(),
    takes: 'now',
    lost: () => lost++,
  })
  queue.told({ is: 'named', id: 'first' })
  queue.push('a')
  await elapse(0)
  queue.told({ is: 'named', id: 'first' })
  await elapse(0)
  queue.back(written[0]?.line ?? '', 1)
  queue.push('b')
  await elapse(0)
  queue.told({ is: 'named', id: 'second' })
  await elapse(0)
  expect(written.map((key) => key.shell)).toEqual(['first', 'first'])
  expect(lost).toBe(1)
})

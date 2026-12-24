import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import type { OrdendFrame } from '@orden/online/wire'
import { KEPT } from '../src/ring'
import { sessionProcesses } from '../src/proc'
import { Ordend } from '../src/ordend'
import type { Saved } from '../src/saves'
import { Session, type Machine } from '../src/session'
import { cells, terminal, text, written } from './cells'
import { bytes, healthy, linked, until } from './link'

const COLS = 100
const ROWS = 30
const here = join(import.meta.dirname, '..')
const HOLDER = join(here, 'dist', 'hold.cjs')
let home: string
let holds: string
const ended: { end: () => void }[] = []
beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), 'ordend-home-'))
  holds = mkdtempSync(join(tmpdir(), 'ordend-holds-'))
  if (process.platform !== 'linux') return
  const built = spawnSync(process.execPath, ['build.ts'], { cwd: here, stdio: 'inherit' })
  expect(built.status).toBe(0)
})
afterEach(() => {
  for (const one of ended.splice(0)) one.end()
})
afterAll(() => {
  rmSync(home, { recursive: true, force: true })
  rmSync(holds, { recursive: true, force: true })
})
function machine(pidsMax = 4096): Machine & { frames: OrdendFrame[] } {
  const frames: OrdendFrame[] = []
  return {
    holder: HOLDER,
    holds,
    shell: '/bin/bash',
    home,
    user: null,
    env: {
      HOME: home,
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      TERM: 'xterm-256color',
      LANG: 'C.UTF-8',
    },
    pidsMax,
    cgroups: null,
    frames,
    send: (frame) => frames.push(frame),
  }
}
function described(pids: number[]): string {
  return pids
    .slice(0, 20)
    .map((pid) => {
      try {
        const stat = readFileSync(`/proc/${String(pid)}/stat`, 'utf8')
        const [state, parent] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
        return `${String(pid)} ${state ?? '?'} under ${parent ?? '?'}`
      } catch {
        return `${String(pid)} gone`
      }
    })
    .join(', ')
    .concat(pids.length > 20 ? `, and ${String(pids.length - 20)} more` : '')
}
function session(on: Machine, id = 's_test', saved?: Saved): Session {
  const one = new Session(id, COLS, ROWS, on, saved)
  ended.push(one)
  return one
}
async function running(one: Session): Promise<number> {
  await until(() => one.pid !== undefined)
  return one.pid ?? 0
}
function watcher(frames: OrdendFrame[], from = 0, start = 0, term = terminal(COLS, ROWS)) {
  let read = from
  let next = start
  return {
    term,
    get next() {
      return next
    },
    async caught(): Promise<void> {
      for (; read < frames.length; read++) {
        const frame = frames[read]
        if (frame?.t !== 'out') continue
        if (frame.seq + frame.data.length <= next) continue
        expect(frame.seq).toBe(next)
        next = frame.seq + frame.data.length
        await written(term, frame.data)
      }
    },
  }
}
type Watcher = ReturnType<typeof watcher>
async function shows(seen: Watcher, what: (term: Watcher['term']) => boolean): Promise<void> {
  await until(async () => {
    await seen.caught()
    return what(seen.term)
  }, 50_000).catch(() => {
    throw new Error(`the screen never showed it; it shows:\n${text(seen.term)}`)
  })
}
async function typed(
  one: Session,
  seen: Watcher,
  keys: string,
  what: (term: Watcher['term']) => boolean,
): Promise<void> {
  one.input(bytes(keys))
  await shows(seen, what)
}
async function even(one: Watcher, other: Watcher): Promise<void> {
  await until(async () => {
    await one.caught()
    await other.caught()
    return one.next === other.next
  })
}
function answered(frames: OrdendFrame[], asked: number, since: number): OrdendFrame | undefined {
  return frames.slice(asked).find((frame) => frame.t === 'screen' || (frame.t === 'out' && frame.seq === since))
}
const second = (term: Watcher['term']) => term.buffer.active.type === 'alternate'
const wrote = (word: string) => (term: Watcher['term']) =>
  second(term) && text(term).includes(word) && !text(term).includes('-- INSERT --')
function gone(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${String(pid)}/stat`, 'utf8')
    return stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')
  } catch {
    return true
  }
}
describe.runIf(process.platform === 'linux')('a session', () => {
  test('echoes what is typed', async () => {
    const on = machine()
    const one = session(on)
    const seen = watcher(on.frames)
    one.input(bytes('echo orden-$((6*7))\r'))
    await until(async () => {
      await seen.caught()
      return text(seen.term).includes('orden-42')
    })
  })
  test('a late joiner past the kept megabyte draws what a watcher saw, vim and colours', async () => {
    const on = machine()
    const one = session(on)
    const seen = watcher(on.frames)
    await typed(one, seen, 'seq 1 200000; echo counted-$((1+1))\r', (term) => text(term).includes('counted-2'))
    expect(seen.next).toBeGreaterThan(KEPT)
    await typed(
      one,
      seen,
      "printf '\\e[1;31mred \\e[38;5;200mpink \\e[38;2;1;2;3;48;5;22mtrue\\e[0m plain \\e[4mline\\n'\r",
      (term) => text(term).includes('plain line'),
    )
    await typed(one, seen, 'vim -u NONE -N -i NONE -n notes.txt\r', second)
    await typed(one, seen, 'ihello from vim\x1b', wrote('hello from vim'))
    await typed(one, seen, ':set number\r', (term) => /^ +1 hello from vim/m.test(text(term)))
    const { answer, drawn, at } = await screenOf(one, on.frames)
    const joiner = watcher(on.frames, at + 1, answer.seq, drawn)
    await typed(one, seen, 'ojoined\x1b', wrote('joined'))
    await even(seen, joiner)
    expect(drawn.buffer.active.type).toBe('alternate')
    expect(text(drawn)).toContain('joined')
    expect(cells(drawn)).toEqual(cells(seen.term))
    await typed(one, seen, ':q!\r', (term) => !second(term))
  })
  test('a reconnect inside the kept megabyte is sent the bytes it missed, outside it the screen', async () => {
    const on = machine()
    const one = session(on)
    const seen = watcher(on.frames)
    await typed(one, seen, 'echo first\r', (term) => /^first$/m.test(text(term)))
    const drew = seen.next
    const drawn = terminal(COLS, ROWS)
    await written(drawn, collected(on.frames, 0, drew))
    await typed(one, seen, 'printf "\\e[32msecond\\e[0m\\n"\r', (term) => /^second$/m.test(text(term)))
    const asked = on.frames.length
    await one.want(drew)
    const answer = answered(on.frames, asked, drew)
    expect(answer).toMatchObject({ t: 'out', seq: drew })
    if (answer?.t !== 'out') throw new Error('no answer')
    await written(drawn, answer.data)
    const behind = watcher(on.frames, on.frames.indexOf(answer) + 1, drew + answer.data.length, drawn)
    await even(seen, behind)
    expect(cells(drawn)).toEqual(cells(seen.term))
    await typed(one, seen, 'head -c 1300000 /dev/zero | tr "\\0" x; echo\r', () => seen.next - drew > KEPT)
    const again = on.frames.length
    await one.want(drew)
    expect(answered(on.frames, again, drew)?.t).toBe('screen')
  })
  test('says the program in front, and the shell again after it', async () => {
    const on = machine()
    const one = session(on)
    one.input(bytes('sleep 30\r'))
    await until(() => on.frames.some((frame) => frame.t === 'program' && frame.name === 'sleep'))
    one.input(bytes('\x03'))
    await until(() => {
      const last = on.frames.filter((frame) => frame.t === 'program').at(-1)
      return last?.t === 'program' && last.name === null
    })
  })
  test('a fork bomb is held at the process limit, and ending the session ends all of it', async () => {
    const mine = spawnSync('ps', ['-L', '-u', String(process.getuid?.()), '-o', 'lwp=']).stdout.toString()
    const limit = mine.split('\n').filter(Boolean).length + 150
    const on = machine(limit)
    const one = session(on, 's_bomb')
    const shell = await running(one)
    one.input(bytes('b() { b | b & }; b\r'))
    await until(() => said(on.frames).split('Resource temporarily unavailable').length > 30, 50_000)
    expect(sessionProcesses(shell).length).toBeLessThanOrEqual(limit)
    const asked = on.frames.length
    await one.want(0)
    expect(on.frames[asked]?.t).toMatch(/^(out|screen)$/)
    expect(spawnSync('true').status).toBe(0)
    one.end()
    const ending = new Set(sessionProcesses(shell))
    await until(() => {
      const left = sessionProcesses(shell)
      const born = left.filter((pid) => !ending.has(pid))
      if (born.length > 0) throw new Error(`forked after the end: ${described(born)}`)
      return left.length === 0
    }).catch((error: unknown) => {
      throw new Error(`${String(error)}; left: ${described(sessionProcesses(shell))}`)
    })
    const next = machine(limit)
    const after = session(next, 's_after')
    const seen = watcher(next.frames)
    after.input(bytes('echo still-$((2+3))\r'))
    await until(async () => {
      await seen.caught()
      return text(seen.term).includes('still-5')
    })
  })
})
function said(frames: OrdendFrame[]): string {
  return Buffer.from(collected(frames, 0, Infinity)).toString('utf8')
}
function collected(frames: OrdendFrame[], from: number, to: number): Uint8Array {
  const parts: Uint8Array[] = []
  for (const frame of frames) {
    if (frame.t !== 'out') continue
    const start = Math.max(from, frame.seq)
    const end = Math.min(to, frame.seq + frame.data.length)
    if (end > start) parts.push(frame.data.subarray(start - frame.seq, end - frame.seq))
  }
  return Buffer.concat(parts)
}
function ticks(seen: string): number[] {
  return [...seen.matchAll(/tick-(\d+)/g)].map((match) => Number(match[1]))
}
const TICKING = 'n=0; while :; do n=$((n+1)); echo tick-$n; sleep 0.2; done\r'
async function follow(
  term: ReturnType<typeof terminal>,
  frames: readonly OrdendFrame[],
  next: number,
): Promise<number> {
  for (const frame of frames) {
    if (frame.t !== 'out') continue
    const end = frame.seq + frame.data.length
    if (end <= next) continue
    expect(frame.seq).toBeLessThanOrEqual(next)
    await written(term, frame.data.subarray(next - frame.seq))
    next = end
  }
  return next
}
async function screenOf(one: Session, frames: OrdendFrame[]) {
  const asked = frames.length
  await one.want(0)
  const answer = frames.slice(asked).find((frame) => frame.t === 'screen')
  if (answer?.t !== 'screen') throw new Error('no screen')
  const drawn = terminal(answer.cols, answer.rows)
  await written(drawn, answer.data)
  return { answer, drawn, at: frames.indexOf(answer) }
}
describe.runIf(process.platform === 'linux')('through a restart of ordend', () => {
  test('a program goes on, and a device is sent exactly what it missed', async () => {
    const before = machine()
    const first = new Session('s_on', COLS, ROWS, before)
    const seen = watcher(before.frames)
    first.input(bytes(TICKING))
    await until(async () => {
      await seen.caught()
      return ticks(text(seen.term)).length >= 3
    })
    const saved = await first.save(Date.now())
    first.detach()
    await seen.caught()
    expect(seen.next).toBeGreaterThanOrEqual(saved.seq)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const after = machine()
    const again = session(after, 's_on', saved)
    let next = seen.next
    await until(async () => {
      next = await follow(seen.term, after.frames, next)
      return (ticks(text(seen.term)).at(-1) ?? 0) >= (ticks(text(seen.term))[2] ?? 0) + 15
    })
    const all = ticks(text(seen.term))
    expect(all).toEqual(all.map((_, at) => (all[0] ?? 0) + at))
    const { answer, drawn } = await screenOf(again, after.frames)
    expect(answer.restored).toBeUndefined()
    expect(ticks(text(drawn)).length).toBeGreaterThan(10)
    expect(after.frames.some((frame) => frame.t === 'ended')).toBe(false)
  })
  test('a full-screen program comes back whole, on its second screen, and takes keys', async () => {
    const before = machine()
    const first = new Session('s_vim', COLS, ROWS, before)
    const seen = watcher(before.frames)
    await typed(first, seen, 'vim -u NONE -N -i NONE -n notes.txt\r', second)
    await typed(first, seen, 'ihello from vim\x1b', wrote('hello from vim'))
    const saved = await first.save(Date.now())
    first.detach()
    const after = machine()
    const again = session(after, 's_vim', saved)
    const back = await screenOf(again, after.frames)
    expect(back.drawn.buffer.active.type).toBe('alternate')
    expect(text(back.drawn)).toContain('hello from vim')
    again.input(bytes('ojoined\x1b'))
    let shown = ''
    await until(async () => {
      const { drawn } = await screenOf(again, after.frames)
      shown = text(drawn)
      return wrote('joined')(drawn)
    }, 50_000).catch(() => {
      throw new Error(`the screen never showed it; it shows:\n${shown}`)
    })
    again.input(bytes(':q!\r'))
    await until(async () => !second((await screenOf(again, after.frames)).drawn))
  })
  test('a shell that ended while ordend was away is said ended when it comes back', async () => {
    const before = machine()
    const first = new Session('s_gone', COLS, ROWS, before)
    first.input(bytes('sleep 1; exit 3\r'))
    const shell = await running(first)
    first.detach()
    await until(() => gone(shell))
    const after = machine()
    session(after, 's_gone')
    await until(() => after.frames.some((frame) => frame.t === 'ended'))
    expect(after.frames.find((frame) => frame.t === 'ended')).toMatchObject({ code: 3 })
  })
  test('where the holder is gone too, the saved screen comes back above a fresh shell', async () => {
    const before = machine()
    const first = new Session('s_rebooted', COLS, ROWS, before)
    first.input(bytes('cd /tmp; echo saved-$((5+5))\r'))
    await until(() => Buffer.concat(outOf(before.frames)).includes('saved-10'))
    const saved = await first.save(Date.now())
    first.end()
    const after = machine()
    const again = session(after, 's_rebooted', saved)
    const { answer, drawn } = await screenOf(again, after.frames)
    expect(answer.restored?.at).toBe(saved.at)
    expect(text(drawn)).toContain('saved-10')
    again.input(bytes('pwd\r'))
    await until(() => Buffer.concat(outOf(after.frames)).includes('/tmp\r\n'))
  })
})
function outOf(frames: readonly OrdendFrame[]): Uint8Array[] {
  return frames.flatMap((frame) => (frame.t === 'out' ? [frame.data] : []))
}
describe.runIf(process.platform === 'linux')('the machine', () => {
  test('lists every session, and every holder still running that nobody opened since', async () => {
    const state = mkdtempSync(join(tmpdir(), 'ordend-state-'))
    const options = { ...machine(), state, activityEvery: 60_000, homeEvery: 60 * 60_000 }
    const first = new Ordend(options)
    await first.receive({ t: 'open', session: 's_listed', cols: COLS, rows: ROWS })
    await first.receive({ t: 'in', session: 's_listed', data: bytes('sleep 600\r') })
    await until(async () => (await first.list()).some((one) => one.session === 's_listed' && one.program === 'sleep'))
    expect((await first.list()).find((one) => one.session === 's_listed')?.at).toBeGreaterThan(0)
    first.stop()
    const second = new Ordend(options)
    ended.push({ end: () => second.stop(true) })
    expect(await second.list()).toContainEqual({
      session: 's_listed',
      program: 'sleep',
      title: null,
      alive: true,
      at: null,
    })
    await second.receive({ t: 'close', session: 's_listed' })
    await until(async () => !(await second.list()).some((one) => one.session === 's_listed'))
    rmSync(state, { recursive: true, force: true })
  })
  test('counts the output and the CPU of the last stretch', async () => {
    const state = mkdtempSync(join(tmpdir(), 'ordend-state-'))
    const frames: OrdendFrame[] = []
    const ordend = new Ordend({
      ...machine(),
      state,
      activityEvery: 60_000,
      homeEvery: 60 * 60_000,
    })
    ended.push({ end: () => ordend.stop(true) })
    ordend.attach((frame) => frames.push(frame))
    await ordend.receive({ t: 'open', session: 's_busy', cols: COLS, rows: ROWS })
    ordend.activity()
    await ordend.receive({
      t: 'in',
      session: 's_busy',
      data: bytes('timeout 3 sh -c "while :; do :; done"; echo spun\r'),
    })
    await until(() => frames.some((frame) => frame.t === 'out' && Buffer.from(frame.data).includes('spun\r\n')))
    const activity = ordend.activity()
    expect(activity.output).toBeGreaterThan(0)
    expect(activity.cpu).toBeGreaterThan(0.01)
    expect(ordend.activity().output).toBe(0)
    rmSync(state, { recursive: true, force: true })
  })
})
describe.runIf(process.platform === 'linux')('ordend, the program', () => {
  const SECRET = 'boot-secret'
  let state: string
  let child: ChildProcess | null = null
  beforeAll(() => {
    state = mkdtempSync(join(tmpdir(), 'ordend-boot-'))
  })
  afterAll(() => {
    child?.kill('SIGKILL')
    rmSync(state, { recursive: true, force: true })
  })
  async function booted(url: string, port: number): Promise<ChildProcess> {
    const started = spawn(process.execPath, [join(here, 'dist', 'ordend.cjs')], {
      env: {
        ...process.env,
        HOME: home,
        SHELL: '/bin/bash',
        ORDEND_SECRET: SECRET,
        ORDEND_PORT: String(port),
        ORDEND_HOST: '127.0.0.1',
        ORDEND_STATE: state,
      },
      stdio: 'inherit',
    })
    await healthy(url)
    return started
  }
  async function stopped(signal: NodeJS.Signals): Promise<number | null> {
    const exited = new Promise<number | null>((resolve) => child?.once('exit', resolve))
    child?.kill(signal)
    return await exited
  }
  async function rejoined(url: string, session: string) {
    const link = await linked(url, SECRET)
    link.send({ t: 'open', session, cols: COLS, rows: ROWS })
    link.send({ t: 'want', session, since: 0 })
    await until(() => link.frames.some((frame) => frame.t === 'screen'))
    const screen = link.frames.find((frame) => frame.t === 'screen')
    if (screen?.t !== 'screen') throw new Error('no screen')
    const drawn = terminal(screen.cols, screen.rows)
    await written(drawn, screen.data)
    return { link, screen, drawn }
  }
  test('a program goes on through SIGTERM, SIGKILL and a restart of ordend, its screen with it', async () => {
    const port = await freePort()
    const url = `ws://127.0.0.1:${String(port)}`
    child = await booted(url, port)
    const link = await linked(url, SECRET)
    link.send({ t: 'open', session: 's_kept', cols: COLS, rows: ROWS })
    link.send({
      t: 'in',
      session: 's_kept',
      data: bytes(
        'cd /tmp; echo kept-$((40+2)) "secret=${ORDEND_SECRET:-none}" "hold=${ORDEND_HOLD:-none}"; sleep 2; echo after-$((3+4))\r',
      ),
    })
    await until(() => link.text('s_kept').includes('kept-42'))
    expect(link.text('s_kept')).toContain('secret=none')
    expect(link.text('s_kept')).toContain('hold=none')
    expect(await stopped('SIGTERM')).toBe(0)
    expect(readdirSync(join(state, 'sessions'))).toEqual(['s_kept.json'])
    const saved: unknown = JSON.parse(readFileSync(join(state, 'sessions', 's_kept.json'), 'utf8'))
    expect(saved).toMatchObject({ v: 2, folder: '/tmp' })
    link.close()
    child = await booted(url, port)
    const back = await rejoined(url, 's_kept')
    expect(back.screen.restored).toBeUndefined()
    expect(text(back.drawn)).toContain('kept-42')
    await until(() => (text(back.drawn) + back.link.text('s_kept')).includes('after-7'))
    back.link.send({ t: 'in', session: 's_kept', data: bytes('pwd\r') })
    await until(() => back.link.text('s_kept').includes('/tmp\r\n'))
    back.link.close()
    expect(await stopped('SIGKILL')).toBeNull()
    child = await booted(url, port)
    const killed = await rejoined(url, 's_kept')
    expect(killed.screen.restored).toBeUndefined()
    killed.link.send({ t: 'in', session: 's_kept', data: bytes('echo still-$((1+1))\r') })
    await until(() => killed.link.text('s_kept').includes('still-2'))
    const exited = new Promise<number | null>((resolve) => child?.once('exit', resolve))
    killed.link.send({ t: 'restart' })
    expect(await exited).toBe(75)
    killed.link.close()
    child = await booted(url, port)
    const restarted = await rejoined(url, 's_kept')
    expect(restarted.screen.restored).toBeUndefined()
    expect(text(restarted.drawn)).toContain('still-2')
    restarted.link.close()
  })
  test('where the program went with its machine, the screen comes back above a fresh shell', async () => {
    const port = await freePort()
    const url = `ws://127.0.0.1:${String(port)}`
    child?.kill('SIGKILL')
    child = await booted(url, port)
    const link = await linked(url, SECRET)
    link.send({ t: 'open', session: 's_kept', cols: COLS, rows: ROWS })
    link.send({ t: 'in', session: 's_kept', data: bytes('echo holder=$PPID\r') })
    await until(() => /holder=\d+/.test(link.text('s_kept')))
    const holder = Number(/holder=(\d+)/.exec(link.text('s_kept'))?.[1])
    expect(await stopped('SIGTERM')).toBe(0)
    link.close()
    process.kill(holder, 'SIGKILL')
    await until(() => !existsSync(`/proc/${String(holder)}`))
    child = await booted(url, port)
    const back = await rejoined(url, 's_kept')
    expect(back.screen.restored?.at).toBeGreaterThan(0)
    expect(text(back.drawn)).toContain('kept-42')
    back.link.send({ t: 'in', session: 's_kept', data: bytes('pwd\r') })
    await until(() => back.link.text('s_kept').includes('/tmp\r\n'))
    back.link.send({ t: 'close', session: 's_kept' })
    await until(() => !existsSync(join(state, 'holds', 's_kept.sock')))
    await until(() => readdirSync(join(state, 'sessions')).length === 0)
    back.link.close()
  })
  test('ending a session no open asked for since ordend started ends its program too', async () => {
    const port = await freePort()
    const url = `ws://127.0.0.1:${String(port)}`
    child?.kill('SIGKILL')
    child = await booted(url, port)
    const link = await linked(url, SECRET)
    link.send({ t: 'open', session: 's_quiet', cols: COLS, rows: ROWS })
    link.send({ t: 'in', session: 's_quiet', data: bytes('echo shell=$$; sleep 600\r') })
    await until(() => /shell=\d+/.test(link.text('s_quiet')))
    const shell = Number(/shell=(\d+)/.exec(link.text('s_quiet'))?.[1])
    expect(await stopped('SIGKILL')).toBeNull()
    link.close()
    expect(sessionProcesses(shell).length).toBeGreaterThan(0)
    child = await booted(url, port)
    const again = await linked(url, SECRET)
    again.send({ t: 'close', session: 's_quiet' })
    await until(() => sessionProcesses(shell).length === 0)
    await until(() => !existsSync(join(state, 'holds', 's_quiet.sock')))
    again.close()
  })
})
function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })
}

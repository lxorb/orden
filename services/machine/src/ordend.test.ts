import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import type { OrdendFrame } from '@orden/online/wire'
import { socketOf } from './held'
import { type Exit, frameOf, Frames, HOLD_VERSION, type ToHolder, toHolderOf } from './hold-wire'
import { Ordend } from './ordend'
import { Screen } from './screen'

const made: { ordend: Ordend; state: string }[] = []
const holders: { server: Server; sockets: Set<Socket> }[] = []
afterEach(() => {
  for (const { ordend, state } of made.splice(0)) {
    ordend.stop()
    rmSync(state, { recursive: true, force: true })
  }
  for (const { server, sockets } of holders.splice(0)) {
    for (const socket of sockets) socket.destroy()
    server.close()
  }
})
function machine(call: (url: string) => Promise<number> = () => Promise.resolve(200), restart?: () => void) {
  const state = mkdtempSync(join(tmpdir(), 'ordend-state-'))
  const ordend = new Ordend({
    state,
    home: state,
    shell: '/bin/sh',
    user: null,
    env: {},
    pidsMax: 64,
    cgroups: null,
    activityEvery: 60_000,
    homeEvery: 60_000,
    holder: '',
    call,
    ...(restart ? { restart } : {}),
  })
  made.push({ ordend, state })
  const said: OrdendFrame[] = []
  return { ordend, said, state, attach: () => ordend.attach((frame) => said.push(frame)) }
}
const NO_PROCESS = 4_194_305
async function holding(
  state: string,
  session: string,
  { later = false, exited = null as Exit | null, name = 'shell-1' } = {},
) {
  const heard: ToHolder[] = []
  const sockets = new Set<Socket>()
  let answer: () => void = () => undefined
  const asked = later ? new Promise<void>((settle) => (answer = settle)) : Promise.resolve()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('error', () => undefined)
    const frames = new Frames()
    socket.on('data', (chunk: Buffer) => {
      for (const raw of frames.push(chunk)) {
        const frame = toHolderOf(raw)
        if (frame) heard.push(frame)
      }
    })
    void asked.then(() => {
      if (!socket.writable) return
      socket.write(
        frameOf({
          t: 'hello',
          v: HOLD_VERSION,
          holder: NO_PROCESS,
          shell: NO_PROCESS,
          base: 0,
          from: 0,
          end: 0,
          cols: 80,
          rows: 24,
          exited,
          name,
        }),
      )
    })
  })
  holders.push({ server, sockets })
  await new Promise<void>((listening) => server.listen(socketOf(join(state, 'holds'), session), listening))
  const exits = (code: number) => {
    for (const socket of sockets) socket.write(frameOf({ t: 'exit', code }))
  }
  const gone = () => {
    for (const socket of sockets) socket.destroy()
    server.close()
  }
  return { heard, answer, exits, gone }
}
test('a callback is made on the machine and answered with its status', async () => {
  const asked: string[] = []
  const { ordend, said, attach } = machine((url) => {
    asked.push(url)
    return Promise.resolve(302)
  })
  attach()
  const url = 'http://localhost:54545/callback?code=c'
  await ordend.receive({ t: 'callback', session: 's_1', url })
  expect(asked).toEqual([url])
  expect(said).toEqual([{ t: 'called', session: 's_1', url, status: 302 }])
})
test('a callback anywhere but this machine is never made', async () => {
  const asked: string[] = []
  const { ordend, said, attach } = machine((url) => {
    asked.push(url)
    return Promise.resolve(200)
  })
  attach()
  await ordend.receive({ t: 'callback', session: 's_1', url: 'http://169.254.169.254:80/' })
  expect(asked).toEqual([])
  expect(said).toEqual([])
})
test('opens nothing with no link to say it on, or no session to say it for', () => {
  const { ordend, said, attach } = machine()
  expect(ordend.open('https://a.b/', 's_1')).toBe(false)
  attach()
  expect(ordend.open('https://a.b/', 's_1')).toBe(false)
  expect(said).toEqual([])
})
test('restart saves every screen and hands ordend to its supervisor, saying nothing', async () => {
  let restarted = 0
  const { ordend, said, attach } = machine(undefined, () => {
    restarted += 1
  })
  attach()
  await ordend.receive({ t: 'restart' })
  expect(restarted).toBe(1)
  expect(said).toEqual([])
})
test('a session closed while its screen is being saved leaves nothing to come back (lxorb/orden-issues#3020)', async () => {
  const { ordend, attach, state } = machine()
  attach()
  await holding(state, 's_1')
  await ordend.receive({ t: 'open', session: 's_1', cols: 80, rows: 24 })
  await ordend.saveAll()
  expect(readdirSync(join(state, 'sessions'))).toEqual(['s_1.json'])
  const drawing = vi.spyOn(Screen.prototype, 'serialized').mockImplementationOnce(async () => {
    await ordend.receive({ t: 'close', session: 's_1' })
    return ''
  })
  await ordend.saveAll()
  expect(drawing).toHaveBeenCalledOnce()
  drawing.mockRestore()
  expect(readdirSync(join(state, 'sessions'))).toEqual([])
})
test('a pasted picture is answered with where it was written, once its last part is here', async () => {
  const { ordend, said, attach } = machine()
  attach()
  const id = '0123456789abcdef0123'
  const part = (value: number, last: boolean) =>
    ordend.receive({
      t: 'image',
      session: 's_1',
      id,
      kind: 'png',
      data: new Uint8Array([value]),
      last,
    })
  await part(1, false)
  expect(said).toEqual([])
  await part(2, true)
  expect(said).toEqual([
    {
      t: 'image',
      session: 's_1',
      id,
      path: expect.stringMatching(/\.cache[\\/]orden[\\/]images[\\/]0123456789abcdef0123\.png$/) as string,
    },
  ])
})
test('every report says the disk the home is on', () => {
  const { ordend } = machine()
  const disk = ordend.activity().disk
  expect(disk?.total).toBeGreaterThan(0)
  expect(disk?.used).toBeLessThanOrEqual(disk?.total ?? 0)
})
test('asked for its sessions, answers every one it has: none yet', async () => {
  const { ordend, said, attach } = machine()
  attach()
  await ordend.receive({ t: 'list' })
  expect(said).toEqual([{ t: 'sessions', sessions: [] }])
})
test('a watcher’s open starts no shell on a session nothing holds', async () => {
  const { ordend, said, attach } = machine()
  attach()
  await ordend.receive({ t: 'open', session: 's_none', cols: 80, rows: 24, watching: true })
  await ordend.receive({ t: 'list' })
  expect(said).toEqual([{ t: 'sessions', sessions: [] }])
})
test('a watcher’s open finds a program still running in its holder', async () => {
  const { ordend, attach, state } = machine()
  attach()
  const holder = await holding(state, 's_held')
  await ordend.receive({ t: 'open', session: 's_held', cols: 80, rows: 24, watching: true })
  await vi.waitFor(() => {
    expect(holder.heard).toEqual([{ t: 'attach', since: 0 }])
  })
})
test('a want right behind a watcher’s open is not lost while the holder is asked', async () => {
  const { ordend, said, attach, state } = machine()
  attach()
  const holder = await holding(state, 's_held', { later: true })
  const open = ordend.receive({ t: 'open', session: 's_held', cols: 80, rows: 24, watching: true })
  const want = ordend.receive({ t: 'want', session: 's_held', since: 7 })
  const typed = ordend.receive({ t: 'in', session: 's_held', data: new Uint8Array([120]) })
  holder.answer()
  await Promise.all([open, want, typed])
  expect(said).toContainEqual(expect.objectContaining({ t: 'screen', session: 's_held', seq: 0 }))
  await vi.waitFor(() => {
    expect(holder.heard).toEqual([
      { t: 'attach', since: 0 },
      { t: 'in', data: new Uint8Array([120]) },
    ])
  })
})
test('a want behind an open that finds nothing is nothing, and frames after it go on', async () => {
  const { ordend, said, attach, state } = machine()
  attach()
  const holder = await holding(state, 's_gone', { later: true, exited: { code: 0 } })
  const open = ordend.receive({ t: 'open', session: 's_gone', cols: 80, rows: 24, watching: true })
  const want = ordend.receive({ t: 'want', session: 's_gone', since: 0 })
  holder.answer()
  await Promise.all([open, want])
  await ordend.receive({ t: 'list' })
  expect(said).toEqual([
    { t: 'sessions', sessions: [{ session: 's_gone', program: null, title: null, alive: false, at: null }] },
  ])
})
test('an ended session is started again by an open, but not by a watcher’s', async () => {
  const { ordend, said, attach, state } = machine()
  attach()
  const holder = await holding(state, 's_1')
  const open = { t: 'open', session: 's_1', cols: 80, rows: 24 } as const
  await ordend.receive(open)
  await vi.waitFor(() => {
    expect(holder.heard).toEqual([{ t: 'attach', since: 0 }])
  })
  holder.exits(0)
  await vi.waitFor(() => {
    expect(said).toContainEqual({ t: 'ended', session: 's_1', code: 0 })
  })
  holder.gone()
  const alive = async () => {
    await ordend.receive({ t: 'list' })
    const listed = said.at(-1)
    return listed?.t === 'sessions' ? listed.sessions.map((one) => one.alive) : null
  }
  await ordend.receive({ ...open, watching: true })
  expect(await alive()).toEqual([false])
  await ordend.receive(open)
  expect(await alive()).toEqual([true])
})
test('a key for a shell that ended is not typed into the next one', async () => {
  const { ordend, said, attach, state } = machine()
  const type = (shell: string, data: string) =>
    ordend.receive({ t: 'in', session: 's_1', data: new TextEncoder().encode(data), key: { shell, line: 'a/b', n: 1 } })
  attach()
  const first = await holding(state, 's_1')
  await ordend.receive({ t: 'open', session: 's_1', cols: 80, rows: 24 })
  await vi.waitFor(() => expect(said).toContainEqual({ t: 'shell', session: 's_1', id: 'shell-1' }))
  first.exits(0)
  await vi.waitFor(() => expect(said).toContainEqual({ t: 'ended', session: 's_1', code: 0 }))
  first.gone()
  said.length = 0
  attach()
  await vi.waitFor(() => expect(said).toEqual([{ t: 'shell', session: 's_1', id: 'shell-1' }]))
  const second = await holding(state, 's_1', { later: true, name: 'shell-2' })
  await ordend.receive({ t: 'open', session: 's_1', cols: 80, rows: 24 })
  await type('shell-1', 'rm')
  second.answer()
  await vi.waitFor(() => expect(said).toContainEqual({ t: 'shell', session: 's_1', id: 'shell-2' }))
  await type('shell-2', 'ls')
  const typed = () => second.heard.flatMap((one) => (one.t === 'in' ? [new TextDecoder().decode(one.data)] : []))
  await vi.waitFor(() => expect(typed()).toEqual(['ls']))
})

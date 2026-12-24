import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { Mode } from '../../services/sync/test/power-worker.ts'
import { migrateLocal, wrangler } from '../local-d1.ts'
import { type Way, ways } from './ways.ts'
import { type Struck, World } from './world.ts'

const { values } = parseArgs({
  options: {
    only: { type: 'string', default: '' },
    mode: { type: 'string', default: 'cut' },
    shard: { type: 'string', default: '0/1' },
    lines: { type: 'string', default: '6' },
  },
})
const [shard = 0, shards = 1] = values.shard.split('/').map(Number)
async function freePort(): Promise<number> {
  const taken = createServer().listen(0, '127.0.0.1')
  await once(taken, 'listening')
  const { port } = taken.address() as AddressInfo
  taken.close()
  await once(taken, 'close')
  return port
}
const port = await freePort()
const service = join(import.meta.dirname, '../../services/sync')
const known = /"database_id": "([^"]+)"/.exec(readFileSync(join(service, 'wrangler.jsonc'), 'utf8'))?.[1]
const folder = mkdtempSync(join(tmpdir(), 'orden-power-'))
const config = join(folder, 'wrangler.json')
const objects = { ROOMS: 'NoteRoom', HUB: 'AccountHub', CHATS: 'ChatLog', APPS: 'AppRelay' }
const configured = {
  name: 'orden-power',
  main: join(service, 'test/power-worker.ts'),
  compatibility_date: '2026-09-01',
  compatibility_flags: ['nodejs_compat'],
  d1_databases: [{ binding: 'DB', database_name: 'nib', database_id: known }],
  r2_buckets: [{ binding: 'NOTES', bucket_name: 'power' }],
  durable_objects: { bindings: Object.entries(objects).map(([name, class_name]) => ({ name, class_name })) },
  migrations: [{ tag: 'v1', new_sqlite_classes: Object.values(objects) }],
  vars: {
    BLOG_ROOT: 'orden.test',
    BLOG_CNAME_TARGET: 'cname.orden.test',
    APP_ORIGIN: 'https://app.orden.test',
    SITE_ORIGIN: 'https://orden.test',
    MAIL_FROM: 'Orden <orden@orden.test>',
  },
}
writeFileSync(config, JSON.stringify(configured))
wrangler(['deploy', '--dry-run', '--config', config, '--outdir', join(folder, 'built')])
writeFileSync(config, JSON.stringify({ ...configured, main: join(folder, 'built/power-worker.js'), no_bundle: true }))
const state = join(folder, 'state')
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }
migrateLocal(state)
const server = spawn(
  process.execPath,
  [
    join(service, 'node_modules/wrangler/bin/wrangler.js'),
    'dev',
    '--config',
    config,
    '--persist-to',
    state,
    '--port',
    String(port),
    '--inspector-port',
    String(await freePort()),
    '--show-interactive-dev-session=false',
  ],
  { env, stdio: ['ignore', 'pipe', 'pipe'] },
)
const log: string[] = []
for (const stream of [server.stdout, server.stderr]) stream.on('data', (bytes: Buffer) => log.push(String(bytes)))
const origin = `http://127.0.0.1:${String(port)}`
const up = new Promise<boolean>((tell) => {
  server.once('exit', () => tell(false))
  server.stdout.on('data', () => {
    if (log.join('').includes('Ready on')) tell(true)
  })
})
async function ready(): Promise<void> {
  if ((await up) && (await fetch(`${origin}/health`)).ok) return
  throw new Error(`the server never came up:\n${log.join('')}`)
}
async function begun(way: Way): Promise<World> {
  const world = new World(origin)
  await world.power({ do: 'wipe' })
  await way.before(world)
  await world.idle()
  return world
}
async function ended(world: World, way: Way): Promise<string[]> {
  await world.settle()
  return await world.state(way.people)
}
const without = (left: readonly string[], right: readonly string[]): string[] => {
  const held = new Map<string, number>()
  for (const one of right) held.set(one, (held.get(one) ?? 0) + 1)
  return left.filter((one) => {
    const more = held.get(one) ?? 0
    held.set(one, more - 1)
    return more <= 0
  })
}
const same = (left: readonly string[], right: readonly string[]) => left.join('\n') === right.join('\n')
function shown(state: readonly string[], wanted: readonly string[]): string {
  const cut = (sign: string, lines: string[]) =>
    lines.slice(0, Number(values.lines)).map((one) => `      ${sign} ${one.slice(0, 420)}`)
  return [...cut('+', without(state, wanted)), ...cut('-', without(wanted, state))].join('\n')
}
interface Life extends Struck {
  state: string[]
}
async function life(way: Way, times: number, at: number, mode: Mode): Promise<Life> {
  const world = await begun(way)
  await world.arm(at, mode)
  let struck: Struck | undefined
  for (let round = 0; round < times; round++) {
    await way.go(world).catch((error: unknown) => {
      if (!at) throw error
    })
    const seen = await world.idle()
    struck ??= seen
    if (at && !round) await world.restart()
  }
  return { ...(struck ?? { names: [], dropped: [], off: false }), state: await ended(world, way) }
}
async function lived(way: Way, times: number, at = 0, mode: Mode = 'cut'): Promise<Life> {
  const lives = () => life(way, times, at, mode)
  return await lives().catch(lives).catch(lives)
}
async function tried(way: Way, mode: Mode): Promise<{ cuts: number; between: number; stuck: number }> {
  const { state: untouched } = await lived(way, 0)
  const { state: done, names, dropped } = await lived(way, 1)
  if (dropped.length) console.log(`  ? ${way.name}: never came back: ${dropped.join(', ')}`)
  if (!same(done, (await lived(way, 1)).state)) console.log(`  ? ${way.name}: two whole runs end apart`)
  const { state: doneTwice } = await lived(way, 2)
  let between = 0
  let stuck = 0
  for (let at = 1; at <= names.length; at++) {
    const { state } = await lived(way, 1, at, mode)
    if (same(state, done) || same(state, untouched)) continue
    between++
    const near = without(state, done).length <= without(state, untouched).length ? done : untouched
    console.log(`  ${way.name}: ${mode} at ${String(at)} of ${String(names.length)}, ${names[at - 1] ?? ''}`)
    console.log(`    ends between, nearer to ${near === done ? 'done' : 'not done'}\n${shown(state, near)}`)
    const { state: mended } = await lived(way, 2, at, mode)
    if (same(mended, done) || same(mended, doneTwice)) console.log('    whole once it is asked again')
    else {
      stuck++
      console.log(`    NOT whole when it is asked again\n${shown(mended, done)}`)
    }
  }
  return { cuts: names.length, between, stuck }
}
let failures = 0
function closed(): void {
  server.kill('SIGTERM')
  rmSync(folder, { recursive: true, force: true })
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    closed()
    process.exit(1)
  })
}
try {
  await ready()
  const mine = ways.filter((way) => way.name.includes(values.only)).filter((_, at) => at % shards === shard)
  for (const way of mine) {
    const from = Date.now()
    try {
      const { cuts, between, stuck } = await tried(way, values.mode as Mode)
      failures += between
      const took = ((Date.now() - from) / 1000).toFixed(0)
      console.log(
        `${between ? 'BETWEEN' : 'whole'}  ${way.name}: ${String(cuts)} cuts, ${String(between)} between, ${String(stuck)} stuck, ${took} s`,
      )
    } catch (error) {
      failures++
      console.log(`BROKEN  ${way.name}: ${String(error).slice(0, 800)}`)
    }
  }
} catch (error) {
  failures++
  console.log(String(error))
} finally {
  closed()
}
process.exitCode = failures ? 1 : 0

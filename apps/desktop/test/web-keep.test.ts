import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { ROOT } from './files'

const DAY = 86_400_000
const TEMP = mkdtempSync(join(tmpdir(), 'orden-web-keep-'))
afterAll(() => rmSync(TEMP, { recursive: true, force: true }))
interface Kept {
  files: Record<string, number>
  names: string[]
  builds: { channel: string; release: string; at: number; files: number[] }[]
}
const listing = (dist: string) => join(dist, 'assets', 'kept.json')
const kept = (dist: string) => JSON.parse(readFileSync(listing(dist), 'utf8')) as Kept
const same = (dist: string) => readFileSync(join(dist, 'output'), 'utf8').includes('same=true')
function aged(dist: string, days: number): void {
  const list = kept(dist)
  writeFileSync(
    listing(dist),
    JSON.stringify({ ...list, builds: list.builds.map((one) => ({ ...one, at: one.at - days * DAY })) }),
  )
}
function build(tag: string, prefix = ''): string {
  const dist = mkdtempSync(join(TEMP, 'build-'))
  const files = {
    'index.html': `<script src="/assets/${prefix}main-${tag}.js"></script>`,
    [`assets/${prefix}main-${tag}.js`]: `import './vendor.js'; import('./${prefix}Palette-${tag}.js')`,
    [`assets/${prefix}Palette-${tag}.js`]: `palette ${tag}`,
    'assets/vendor.js': 'vendor',
  }
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, name)), { recursive: true })
    writeFileSync(join(dist, name), text)
  }
  return dist
}
function site(release: string, edge: string) {
  const dist = build(release)
  const ran = spawnSync('bash', [join(ROOT, 'scripts/web-channels.sh'), dist, build(edge, 'u-')], { encoding: 'utf8' })
  expect(ran.status, ran.stderr).toBe(0)
  return dist
}
async function deploy(
  dist: string,
  live: string | number,
  main = '',
  most = 40_000,
  refused: Record<string, number> = {},
): Promise<number | null> {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://x')
    const path = join(String(live), pathname)
    if ((refused[pathname] ?? 0) > 0) {
      refused[pathname] = (refused[pathname] ?? 0) - 1
      if (refused[pathname] % 2) request.socket.destroy()
      else response.writeHead(503).end()
    } else if (typeof live === 'number' || !existsSync(path))
      response.writeHead(typeof live === 'number' ? live : 404).end()
    else response.end(readFileSync(path))
  })
  await new Promise<void>((ready) => void server.listen(0, '127.0.0.1', ready))
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
  const env = { ...process.env, GITHUB_OUTPUT: join(dist, 'output'), ORDEN_WEB_KEEP_MOST: String(most) }
  const ran = spawn('node', [join(ROOT, 'scripts/web-keep.mjs'), dist, origin, '7', main], { env, stdio: 'ignore' })
  const status = await new Promise<number | null>((done) => void ran.on('close', done))
  server.close()
  return status
}
async function ship(dist: string, live: string | number, main = '', most?: number): Promise<string> {
  expect(await deploy(dist, live, main, most)).toBe(0)
  return dist
}
const holds = (live: string, tag: string, prefix = '') =>
  ['main', 'Palette'].filter((piece) => existsSync(join(live, `assets/${prefix}${piece}-${tag}.js`))).length

test('a page left open on an earlier build finds every piece of it, until that build is older than the days kept', async () => {
  const a = await ship(build('a'), 404)
  const b = await ship(build('b'), a)
  const c = await ship(build('c'), b)
  expect([holds(c, 'a'), holds(c, 'b'), holds(c, 'c')]).toEqual([2, 2, 2])
  expect(readFileSync(join(c, 'assets/Palette-a.js'), 'utf8')).toBe('palette a')
  aged(c, 6)
  const d = await ship(build('d'), c)
  expect([holds(d, 'a'), holds(d, 'c')]).toEqual([2, 2])
  aged(d, 2)
  const e = await ship(build('e'), d)
  expect([holds(e, 'a'), holds(e, 'c'), holds(e, 'd')]).toEqual([0, 0, 2])
})
test('the same build of the same main twice is said to be the same, so nothing is deployed for it', async () => {
  const live = await ship(build('a'), 404, 'm1')
  const again = await ship(build('a'), live, 'm1')
  const moved = await ship(build('a'), live, 'm2')
  expect([same(live), same(again), same(moved)]).toEqual([false, true, false])
})
test('a site that answers with an error stops the deploy, so nothing is dropped unseen', async () => {
  const dist = build('a')
  expect(await deploy(dist, 503)).toBe(1)
  expect(existsSync(listing(dist))).toBe(false)
})
test('a file the site fails to answer is asked for again, and one that stays unanswered stops the deploy', async () => {
  const a = await ship(build('a'), 404)
  const b = build('b')
  expect(await deploy(b, a, '', 40_000, { '/assets/main-a.js': 2 })).toBe(0)
  expect([holds(b, 'a'), kept(b).names.includes('main-a.js')]).toEqual([2, true])
  const c = build('c')
  expect(await deploy(c, b, '', 40_000, { '/assets/main-a.js': 3 })).toBe(1)
  expect(existsSync(listing(c))).toBe(false)
})
test('a list that does not read stops the deploy, so no release is taken for gone', async () => {
  const a = await ship(build('a'), 404)
  writeFileSync(listing(a), '{"builds": [')
  expect(await deploy(build('b'), a)).toBe(1)
})
test('a name in the list of the site that would leave assets/ is not fetched', async () => {
  const a = await ship(build('a'), 404)
  const told = kept(a)
  told.files['../index.html'] = Date.now()
  told.builds[0]?.files.push(told.names.push('../index.html') - 1)
  writeFileSync(listing(a), JSON.stringify(told))
  const b = build('b')
  rmSync(join(b, 'index.html'))
  await ship(b, a)
  expect(existsSync(join(b, 'index.html'))).toBe(false)
  expect(kept(b).names).not.toContain('../index.html')
})
test('the current and the previous release stay whole, however many edge builds and days came between', async () => {
  const most = 16
  let live = await ship(site('r0', 'e0'), 404, 'm0', most)
  live = await ship(site('r1', 'e1'), live, 'm1', most)
  for (const at of [1, 2, 3, 4]) live = await ship(site('r1', `f${String(at)}`), live, 'm1', most)
  live = await ship(site('r2', 'e2'), live, 'm2', most)
  for (const at of [1, 2, 3, 4]) live = await ship(site('r2', `g${String(at)}`), live, 'm2', most)
  expect([holds(live, 'r0'), holds(live, 'r1'), holds(live, 'r2')]).toEqual([0, 2, 2])
  expect([holds(live, 'g4', 'u-'), holds(live, 'g3', 'u-'), holds(live, 'e0', 'u-')]).toEqual([2, 2, 0])
  const deployed = readdirSync(live, { recursive: true, withFileTypes: true })
  expect(deployed.filter((one) => one.isFile() && one.name !== 'output').length).toBeLessThanOrEqual(most)
  expect(existsSync(join(live, 'channels.txt'))).toBe(false)
  aged(live, 30)
  live = await ship(site('r3', 'e3'), live, 'm3')
  expect([holds(live, 'r1'), holds(live, 'r2'), holds(live, 'r3')]).toEqual([0, 2, 2])
  expect(holds(live, 'g4', 'u-')).toBe(0)
})
test('a release built again for one main keeps its first and its last build, never every one', async () => {
  let live = await ship(site('r1', 'e1'), 404, 'm1')
  for (const tag of ['r2a', 'r2b', 'r2c']) live = await ship(site(tag, `e${tag}`), live, 'm2')
  live = await ship(site('r2d', 'e9'), live, 'm2', 1)
  expect(['r1', 'r2a', 'r2b', 'r2c', 'r2d'].map((tag) => holds(live, tag))).toEqual([2, 2, 0, 2, 2])
})
test('both workflows that deploy app.orden.so keep the earlier builds once the channels are joined', () => {
  for (const name of ['web-unstable.yml', 'check.yml']) {
    const steps = readFileSync(join(ROOT, '.github/workflows', name), 'utf8')
    const keeping = steps.split(/^ {6}- /m).filter((step) => step.includes('scripts/web-keep.mjs'))
    expect(
      keeping.map((step) => step.includes('continue-on-error')),
      name,
    ).toEqual([false])
    expect(steps, name).toMatch(
      /scripts\/web-channels\.sh[\s\S]*scripts\/web-keep\.mjs [^\n]* https:\/\/app\.orden\.so 7 "\$/,
    )
  }
})

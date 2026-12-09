import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test } from 'vitest'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const DAY = 86_400_000
interface Kept {
  digest: string
  files: Record<string, number>
  names: string[]
  builds: { channel: string; release: string; at: number; files: number[] }[]
}
let server: Server | null = null
afterEach(() => {
  server?.close()
  server = null
})
function build(files: Record<string, string>): string {
  const dist = mkdtempSync(join(tmpdir(), 'orden-web-keep-'))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, name)), { recursive: true })
    writeFileSync(join(dist, name), text)
  }
  return dist
}
function deployed(dist: string | null, status = 404): Promise<string> {
  server?.close()
  const serving = createServer((request, response) => {
    const path = join(dist ?? '', new URL(request.url ?? '/', 'http://x').pathname)
    if (dist === null || !existsSync(path)) {
      response.writeHead(status).end()
      return
    }
    response.writeHead(200).end(readFileSync(path))
  })
  server = serving
  return new Promise((ready) => {
    serving.listen(0, '127.0.0.1', () => ready(`http://127.0.0.1:${(serving.address() as AddressInfo).port}`))
  })
}
function keep(dist: string, origin: string, ...more: string[]): Promise<{ status: number | null; said: string }> {
  return new Promise((done) => {
    const ran = spawn('node', [join(ROOT, 'scripts', 'web-keep.mjs'), dist, origin, ...more], {
      env: {
        ...process.env,
        GITHUB_OUTPUT: join(dist, 'output'),
        ...(process.env.ORDEN_TEST_CLOCK ? { ORDEN_TEST_CLOCK: new Date().toISOString() } : {}),
      },
    })
    let said = ''
    ran.stdout.on('data', (chunk: Buffer) => (said += chunk.toString()))
    ran.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()))
    ran.on('close', (status) => done({ status, said }))
  })
}
const kept = (dist: string) => JSON.parse(readFileSync(join(dist, 'assets', 'kept.json'), 'utf8')) as Kept
const output = (dist: string) => readFileSync(join(dist, 'output'), 'utf8')
const A = {
  'index.html': 'a',
  'assets/main-a.js': 'main a',
  'assets/Palette-a.js': 'palette a',
  'assets/shared.css': 'css',
}
const B = {
  'index.html': 'b',
  'assets/main-b.js': 'main b',
  'assets/Palette-b.js': 'palette b',
  'assets/shared.css': 'css',
}
describe('a page of build A after build B is deployed (#2586)', () => {
  test('still finds every piece of A, which B carries beside its own', async () => {
    const a = build(A)
    expect((await keep(a, await deployed(null))).status).toBe(0)
    expect(Object.keys(kept(a).files).sort()).toEqual(['Palette-a.js', 'main-a.js', 'shared.css'])
    const b = build(B)
    const ran = await keep(b, await deployed(a))
    expect(ran.status, ran.said).toBe(0)
    expect(readFileSync(join(b, 'assets', 'Palette-a.js'), 'utf8')).toBe('palette a')
    expect(readFileSync(join(b, 'assets', 'main-a.js'), 'utf8')).toBe('main a')
    expect(Object.keys(kept(b).files).sort()).toEqual([
      'Palette-a.js',
      'Palette-b.js',
      'main-a.js',
      'main-b.js',
      'shared.css',
    ])
    expect(kept(b).files['main-a.js']).toBe(kept(a).files['main-a.js'])
    expect(output(b)).toContain('same=false')
  })
  test('and of the build before A too, through C', async () => {
    const a = build(A)
    await keep(a, await deployed(null))
    const b = build(B)
    await keep(b, await deployed(a))
    const c = build({ 'index.html': 'c', 'assets/main-c.js': 'main c' })
    await keep(c, await deployed(b))
    expect(readFileSync(join(c, 'assets', 'Palette-a.js'), 'utf8')).toBe('palette a')
    expect(readFileSync(join(c, 'assets', 'Palette-b.js'), 'utf8')).toBe('palette b')
  })
  test('until its build is older than the days they are kept, and then all of it goes', async () => {
    const a = build(A)
    await keep(a, await deployed(null))
    const old = kept(a)
    old.builds = old.builds.map((one) => ({ ...one, at: Date.now() - 8 * DAY }))
    writeFileSync(join(a, 'assets', 'kept.json'), JSON.stringify(old))
    const b = build(B)
    await keep(b, await deployed(a), '7')
    expect(existsSync(join(b, 'assets', 'main-a.js'))).toBe(false)
    expect(existsSync(join(b, 'assets', 'Palette-a.js'))).toBe(false)
    old.builds = old.builds.map((one) => ({ ...one, at: Date.now() - 6 * DAY }))
    writeFileSync(join(a, 'assets', 'kept.json'), JSON.stringify(old))
    const c = build(B)
    await keep(c, await deployed(a), '7')
    expect(existsSync(join(c, 'assets', 'main-a.js'))).toBe(true)
    expect(existsSync(join(c, 'assets', 'Palette-a.js'))).toBe(true)
  })
  test('the same build twice is said to be the same, and a different main is not', async () => {
    const a = build(A)
    await keep(a, await deployed(null), '7', 'main-1')
    const again = build(A)
    const origin = await deployed(a)
    await keep(again, origin, '7', 'main-1')
    expect(output(again)).toContain('same=true')
    const moved = build(A)
    await keep(moved, origin, '7', 'main-2')
    expect(output(moved)).toContain('same=false')
  })
  test('a name that would leave assets/ is not fetched', async () => {
    const a = build(A)
    await keep(a, await deployed(null))
    const told = kept(a)
    told.files['../index.html'] = Date.now()
    told.builds[0]?.files.push(told.names.push('../index.html') - 1)
    writeFileSync(join(a, 'assets', 'kept.json'), JSON.stringify(told))
    const b = build({ 'assets/main-b.js': 'main b' })
    await keep(b, await deployed(a))
    expect(existsSync(join(b, 'index.html'))).toBe(false)
    expect(Object.keys(kept(b).files)).not.toContain('../index.html')
    expect(kept(b).names).not.toContain('../index.html')
  })
  test('a site that answers with an error stops the deploy, so nothing is dropped unseen', async () => {
    const b = build(B)
    const ran = await keep(b, await deployed(null, 503))
    expect(ran.status).toBe(1)
    expect(existsSync(join(b, 'assets', 'kept.json'))).toBe(false)
  })
})
function page(tag: string, prefix = ''): Record<string, string> {
  return {
    'index.html': `<script type="module" src="/assets/${prefix}main-${tag}.js"></script><link rel="stylesheet" href="/assets/${prefix}main-${tag}.css">`,
    [`assets/${prefix}main-${tag}.js`]: `import './vendor-1.js'; const later = () => import('./${prefix}Palette-${tag}.js')`,
    [`assets/${prefix}main-${tag}.css`]: `body { color: red }`,
    [`assets/${prefix}Palette-${tag}.js`]: `export const font = new URL('./${prefix}font-${tag}.woff2', import.meta.url)`,
    [`assets/${prefix}font-${tag}.woff2`]: `font ${prefix}${tag}`,
    'assets/vendor-1.js': 'vendor',
  }
}
function site(release: string, edge: string): { dist: string; release: string; edge: string } {
  const stable = build(page(release))
  const unstable = build(page(edge, 'u-'))
  const ran = spawnSync('bash', [join(ROOT, 'scripts', 'web-channels.sh'), stable, unstable], { encoding: 'utf8' })
  expect(ran.status, ran.stderr).toBe(0)
  return { dist: stable, release: build(page(release)), edge: build(page(edge, 'u-')) }
}
function references(dist: string): string[] {
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  const queue = [...html.matchAll(/\/assets\/([^"']+)/g)].map((one) => one[1] ?? '')
  const seen = new Set<string>()
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (seen.has(next)) continue
    seen.add(next)
    const text = readFileSync(join(dist, 'assets', next), 'utf8')
    for (const one of text.matchAll(/['"]\.\/([^'"]+)['"]/g)) queue.push(one[1] ?? '')
  }
  return [...seen].sort()
}
function loads(open: string, live: string): string[] {
  return references(open).filter(
    (name) =>
      !existsSync(join(live, 'assets', name)) ||
      readFileSync(join(live, 'assets', name), 'utf8') !== readFileSync(join(open, 'assets', name), 'utf8'),
  )
}
async function ship(next: { dist: string }, live: string | null, main: string): Promise<string> {
  const ran = await keep(next.dist, await deployed(live), '7', main)
  expect(ran.status, ran.said).toBe(0)
  return next.dist
}
describe('a page left open on an older build after newer deploys (lxorb/orden-issues#1875)', () => {
  test('loads every piece it names from the current and the previous release, however many edge builds came between', async () => {
    process.env.ORDEN_WEB_KEEP_MOST = '30'
    try {
      const r0 = site('r0', 'e0')
      let live = await ship(r0, null, 'm0')
      const r1 = site('r1', 'e1')
      live = await ship(r1, live, 'm1')
      const edges: { edge: string }[] = []
      for (let at = 0; at < 12; at += 1) {
        const next = site('r1', `f${at}`)
        live = await ship(next, live, 'm1')
        edges.push(next)
      }
      expect(loads(r1.release, live)).toEqual([])
      const r2 = site('r2', 'e2')
      live = await ship(r2, live, 'm2')
      for (let at = 0; at < 12; at += 1) {
        const next = site('r2', `g${at}`)
        live = await ship(next, live, 'm2')
        edges.push(next)
      }
      expect(loads(r2.release, live)).toEqual([])
      expect(loads(r1.release, live)).toEqual([])
      expect(loads(edges.at(-1)?.edge ?? '', live)).toEqual([])
      expect(loads(edges.at(-2)?.edge ?? '', live)).toEqual([])
      expect(loads(r0.release, live)).not.toEqual([])
      for (const one of edges) {
        const missing = loads(one.edge, live).filter((name) => name !== 'vendor-1.js')
        expect([0, 4]).toContain(missing.length)
      }
      expect(readdirSync(join(live, 'assets')).length).toBeLessThanOrEqual(31)
      const said = kept(live)
      expect(said.builds.filter((one) => one.channel === 'stable').map((one) => one.release)).toEqual(['m2', 'm1'])
    } finally {
      delete process.env.ORDEN_WEB_KEEP_MOST
    }
  })
  test('keeps the previous release past the days an edge build is kept', async () => {
    const r1 = site('r1', 'e1')
    let live = await ship(r1, null, 'm1')
    const e2 = site('r2', 'e2')
    live = await ship(e2, live, 'm2')
    const old = kept(live)
    old.builds = old.builds.map((one) => ({ ...one, at: one.at - 30 * DAY }))
    writeFileSync(join(live, 'assets', 'kept.json'), JSON.stringify(old))
    live = await ship(site('r3', 'e3'), live, 'm3')
    expect(loads(e2.release, live)).toEqual([])
    expect(loads(e2.edge, live)).not.toEqual([])
    expect(loads(r1.release, live)).not.toEqual([])
  })
  test('the release built again for one main keeps its first and its last build, never every one', async () => {
    const r1 = site('r1', 'e1')
    let live = await ship(r1, null, 'm1')
    const first = site('r2a', 'e2')
    live = await ship(first, live, 'm2')
    const between = site('r2b', 'e3')
    live = await ship(between, live, 'm2')
    const again = site('r2c', 'e4')
    live = await ship(again, live, 'm2')
    for (let at = 0; at < 3; at += 1) live = await ship(site('r2c', `e${5 + at}`), live, 'm2')
    process.env.ORDEN_WEB_KEEP_MOST = '1'
    try {
      live = await ship(site('r2d', 'e9'), live, 'm2')
    } finally {
      delete process.env.ORDEN_WEB_KEEP_MOST
    }
    expect(loads(first.release, live)).toEqual([])
    expect(loads(again.release, live)).toEqual([])
    expect(loads(between.release, live)).not.toEqual([])
    expect(loads(r1.release, live)).toEqual([])
    expect(kept(live).builds.filter((one) => one.release === 'm2')).toHaveLength(3)
  })
  test('counts every file of the deploy, pages and the list too, against the most a Worker version holds', async () => {
    let live = await ship(site('r1', 'e1'), null, 'm1')
    live = await ship(site('r1', 'e2'), live, 'm1')
    const next = site('r1', 'e3')
    process.env.ORDEN_WEB_KEEP_MOST = '15'
    try {
      live = await ship(next, live, 'm1')
    } finally {
      delete process.env.ORDEN_WEB_KEEP_MOST
    }
    const all = (folder: string): string[] =>
      readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
        one.isDirectory() ? all(join(folder, one.name)) : [one.name],
      )
    expect(all(live).filter((name) => name !== 'output').length).toBeLessThanOrEqual(15)
    expect(loads(next.edge, live)).toEqual([])
    expect(loads(next.release, live)).toEqual([])
  })
  test('a site that still has the kept list of before, a file per name, is carried over', async () => {
    const a = build(A)
    const now = Date.now()
    mkdirSync(join(a, 'assets'), { recursive: true })
    writeFileSync(
      join(a, 'assets', 'kept.json'),
      JSON.stringify({ digest: 'x', files: { 'main-a.js': now, 'Palette-a.js': now, 'shared.css': now } }),
    )
    const b = build(B)
    const ran = await keep(b, await deployed(a))
    expect(ran.status, ran.said).toBe(0)
    expect(readFileSync(join(b, 'assets', 'Palette-a.js'), 'utf8')).toBe('palette a')
    expect(kept(b).builds.map((one) => one.files.length)).toEqual([3, 3])
  })
  test('the list of which channel has which file is read and never deployed', async () => {
    const one = site('r1', 'e1')
    await ship(one, null, 'm1')
    expect(existsSync(join(one.dist, 'channels.txt'))).toBe(false)
    const said = kept(one.dist)
    const sides = Object.fromEntries(
      said.builds.map((one) => [one.channel, one.files.map((at) => said.names[at]).sort()]),
    )
    expect(sides.stable).toEqual(['Palette-r1.js', 'font-r1.woff2', 'main-r1.css', 'main-r1.js', 'vendor-1.js'])
    expect(sides.unstable).toEqual([
      'u-Palette-e1.js',
      'u-font-e1.woff2',
      'u-main-e1.css',
      'u-main-e1.js',
      'vendor-1.js',
    ])
    expect(said.builds.find((one) => one.channel === 'stable')?.release).toBe('m1')
  })
})
describe('the workflows that deploy app.orden.so', () => {
  const read = (name: string) => readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8')
  test('both keep the earlier builds, and the edge builds the release once for each main', () => {
    const edge = read('web-unstable.yml')
    expect(edge).toContain(
      'node scripts/web-keep.mjs "$RUNNER_TEMP/main/apps/desktop/dist" https://app.orden.so 7 "$MAIN"',
    )
    expect(edge).toContain('key: web-release-${{ steps.live.outputs.main }}')
    expect(edge.match(/if: steps\.keep\.outputs\.same != 'true'/g)).toHaveLength(2)
    expect(read('check.yml')).toContain(
      'node scripts/web-keep.mjs apps/desktop/dist https://app.orden.so 7 "$GITHUB_SHA"',
    )
    expect(read('check.yml').indexOf('scripts/web-channels.sh')).toBeLessThan(
      read('check.yml').indexOf('scripts/web-keep.mjs'),
    )
    expect(edge.indexOf('scripts/web-channels.sh')).toBeLessThan(edge.indexOf('scripts/web-keep.mjs'))
    expect(edge).toContain('bash "$GITHUB_WORKSPACE/scripts/web-channels.sh" apps/desktop/dist')
  })
})

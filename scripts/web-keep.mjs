import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const DAY = 86_400_000
const MOST = Number(process.env.ORDEN_WEB_KEEP_MOST) || 40_000
const AT_ONCE = 128
const NAME = /^[\w@+~-][\w@+~.-]*(?:\/[\w@+~-][\w@+~.-]*)*$/
const [dist, origin, days = '7', main = ''] = process.argv.slice(2)
if (!dist || !origin) {
  console.error('usage: node scripts/web-keep.mjs <dist> <origin> [days] [main]')
  process.exit(2)
}
const assets = join(dist, 'assets')
const now = Date.now()
const listing = join(dist, 'channels.txt')
const listed = existsSync(listing) ? readFileSync(listing, 'utf8') : ''
rmSync(listing, { force: true })
function walk(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((one) =>
    one.isDirectory() ? walk(join(folder, one.name)) : [join(folder, one.name)],
  )
}
const built = walk(dist)
  .map((file) => relative(dist, file).split('\\').join('/'))
  .filter((name) => name !== 'assets/kept.json')
  .sort()
const digest = createHash('sha256')
digest.update(`${main}\n`)
for (const name of built) {
  digest.update(
    `${name} ${createHash('sha256')
      .update(readFileSync(join(dist, name)))
      .digest('hex')}\n`,
  )
}
const own = new Set(built.filter((name) => name.startsWith('assets/')).map((name) => name.slice('assets/'.length)))
const sides = { stable: new Set(), unstable: new Set() }
for (const line of listed.split('\n')) {
  const [side, name] = [line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1)]
  if (Object.hasOwn(sides, side) && own.has(name)) sides[side].add(name)
}
for (const name of own) if (!sides.unstable.has(name)) sides.stable.add(name)
const fresh = Object.entries(sides)
  .filter(([, names]) => names.size > 0)
  .map(([channel, names]) => ({
    channel,
    release: channel === 'stable' ? main : '',
    at: now,
    files: [...names].sort(),
  }))
const base = origin.replace(/\/+$/, '')
async function served(name) {
  let said
  for (const wait of [0, 500, 2_000]) {
    await sleep(wait)
    try {
      const answer = await fetch(`${base}/assets/${name}`, { signal: AbortSignal.timeout(30_000) })
      if (answer.status === 404) return null
      if (answer.ok) return Buffer.from(await answer.arrayBuffer())
      said = answer.status
    } catch (error) {
      said = error
    }
  }
  throw new Error(`${base}/assets/${name} did not answer; nothing to deploy`, { cause: said })
}
const list = await served(`kept.json?at=${now}`)
const live = list ? JSON.parse(list) : {}
function earlier() {
  if (Array.isArray(live.builds) && Array.isArray(live.names)) {
    return live.builds.flatMap((one) =>
      one && typeof one.at === 'number' && Array.isArray(one.files)
        ? [
            {
              channel: ['stable', 'unstable'].includes(one.channel) ? one.channel : '',
              release: typeof one.release === 'string' ? one.release : '',
              at: one.at,
              files: one.files
                .map((at) => live.names[at])
                .filter((name) => typeof name === 'string' && NAME.test(name)),
            },
          ]
        : [],
    )
  }
  const deploys = new Map()
  for (const [name, last] of Object.entries(live.files ?? {})) {
    if (!NAME.test(name) || typeof last !== 'number') continue
    if (!deploys.has(last)) deploys.set(last, [])
    deploys.get(last).push(name)
  }
  return [...deploys].map(([at, files]) => ({ channel: '', release: '', at, files }))
}
const same = (one) => `${one.channel} ${one.release} ${[...one.files].sort().join(' ')}`
const ours = new Set(fresh.map(same))
const before = earlier()
  .filter((one) => !ours.has(same(one)))
  .sort((a, b) => b.at - a.at)
const previous = before.find((one) => one.channel === 'stable' && one.release && one.release !== main)?.release
const releases = new Set([main, previous].filter(Boolean))
const kept = [...fresh]
const held = new Set(own)
const pages = built.length - own.size + 1
function hold(one) {
  kept.push(one)
  for (const name of one.files) held.add(name)
}
const releaseBuilds = [...releases].flatMap((release) => {
  const all = before.filter((one) => one.channel === 'stable' && one.release === release)
  return [...new Set([all[0], all.at(-1)])].filter(Boolean)
})
for (const one of releaseBuilds) hold(one)
for (const one of before) {
  if (releaseBuilds.includes(one) || now - one.at > Number(days) * DAY) continue
  if (pages + held.size + one.files.filter((name) => !held.has(name)).length > MOST) break
  hold(one)
}
const there = new Set(own)
let gone = 0
async function carry(name) {
  const bytes = await served(name)
  if (!bytes) {
    gone += 1
    return
  }
  const target = join(assets, name)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, bytes)
  there.add(name)
}
const queue = [...held].filter((name) => !own.has(name))
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await carry(next)
  }),
)
const names = [...there].sort()
const at = new Map(names.map((name, index) => [name, index]))
const builds = kept
  .map((one) => ({ ...one, files: one.files.filter((name) => there.has(name)) }))
  .filter((one) => one.files.length > 0)
const files = {}
for (const one of builds) for (const name of one.files) files[name] = Math.max(files[name] ?? 0, one.at)
const said = digest.digest('hex')
mkdirSync(assets, { recursive: true })
writeFileSync(
  join(assets, 'kept.json'),
  JSON.stringify({
    digest: said,
    files,
    names,
    builds: builds.map((one) => ({ ...one, files: one.files.map((name) => at.get(name)) })),
  }),
)
const unchanged = live.digest === said
const bytes = names.reduce((sum, name) => sum + statSync(join(assets, name)).size, 0)
console.log(
  `assets: ${own.size} of this build, ${names.length - own.size} kept from ${builds.length - fresh.length} earlier builds (releases ${[...releases].map((one) => one.slice(0, 12)).join(', ') || 'none named'} always), ${gone} no longer served, ${Math.round(bytes / 1048576)} MB; ${unchanged ? 'the same build is live' : 'the build differs from the live one'}`,
)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `same=${unchanged}\n`)

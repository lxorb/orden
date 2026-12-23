import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ROOT } from './per-file.mjs'

export type Counts = Record<string, number>
interface Change {
  path: string
  was: number
  now: number
  seen?: string[]
}
interface Counter {
  count: () => Counts
  seen?: (path: string) => string[]
}
export interface Drift {
  missing: boolean
  grown: Change[]
  fresh: Change[]
  stale: Change[]
}

const counters = (root: string) => join(root, 'scripts/ratchets')
const baseline = (name: string, root: string) => join(root, 'apps/desktop/test', `${name}.baseline.json`)

function sorted(counts: Counts): Counts {
  const out: Counts = {}
  for (const path of Object.keys(counts).sort()) if ((counts[path] ?? 0) > 0) out[path] = counts[path] ?? 0
  return out
}

function readBaseline(name: string, root: string): Counts | null {
  const path = baseline(name, root)
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Counts) : null
}

function drift(was: Counts | null, now: Counts): Drift {
  const out: Drift = { missing: was === null, grown: [], fresh: [], stale: [] }
  const known = was ?? {}
  for (const path of [...new Set([...Object.keys(known), ...Object.keys(now)])].sort()) {
    const change = { path, was: known[path] ?? 0, now: now[path] ?? 0 }
    if (!(path in known)) {
      if (change.now > 0) out.fresh.push(change)
    } else if (change.now > change.was) out.grown.push(change)
    else if (change.now < change.was) out.stale.push(change)
  }
  return out
}

const fileOf = (name: string, root: string) => join(counters(root), `${name}.ts`)
const counterOf = async (name: string, root: string) =>
  (await import(pathToFileURL(fileOf(name, root)).href)) as Counter

async function count(name: string, root: string): Promise<Counts> {
  const file = fileOf(name, root)
  const counts = (await counterOf(name, root)).count()
  for (const [path, one] of Object.entries(counts)) {
    if (!Number.isInteger(one) || one < 0) throw new Error(`${file} counts ${String(one)} for ${path}`)
  }
  return sorted(counts)
}

export function write(name: string, now: Counts, root = ROOT): Drift {
  const was = readBaseline(name, root)
  const found = drift(was, now)
  if (was && (found.grown.length > 0 || found.fresh.length > 0)) return found
  writeFileSync(baseline(name, root), `${JSON.stringify(sorted(now), null, 2)}\n`)
  return { missing: false, grown: [], fresh: [], stale: [] }
}

export async function held(name: string, root = ROOT): Promise<Drift> {
  const found = drift(readBaseline(name, root), await count(name, root))
  const { seen } = await counterOf(name, root)
  if (seen) for (const one of [...found.grown, ...found.fresh]) one.seen = seen(one.path)
  return found
}

export function explain(name: string, found: Drift): string {
  const fix = `node scripts/ratchet.ts ${name} --write`
  const add = 'take out what was added; a baseline never grows'
  const said = (one: Change, why: string) => `  ${one.path}: ${String(one.now)}, baseline ${String(one.was)}: ${why}`
  const seen = (one: Change) => (one.seen ?? []).map((place) => `    ${place}`)
  let lines: string[]
  if (found.missing) lines = found.fresh.length > 0 ? [`  no baseline yet: create it with ${fix}`] : []
  else if (found.grown.length + found.fresh.length > 0)
    lines = [
      ...found.grown.flatMap((one) => [said(one, add), ...seen(one)]),
      ...found.fresh.flatMap((one) => [`  ${one.path}: ${String(one.now)}, not in the baseline: ${add}`, ...seen(one)]),
    ]
  else lines = found.stale.map((one) => said(one, `run ${fix} in the same commit`))
  return lines.length > 0 ? [`ratchet ${name}:`, ...lines].join('\n') : ''
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const named = process.argv.slice(2).filter((one) => !one.startsWith('--'))
  const all = existsSync(counters(ROOT)) ? readdirSync(counters(ROOT)).filter((file) => file.endsWith('.ts')) : []
  for (const name of named.length > 0 ? named : all.map((file) => file.slice(0, -3))) {
    if (process.argv.includes('--write')) write(name, await count(name, ROOT))
    const told = explain(name, await held(name))
    if (told) {
      console.error(told)
      process.exitCode = 1
    }
  }
}

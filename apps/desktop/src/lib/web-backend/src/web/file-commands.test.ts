import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import type { Invoke, Read, Took } from '@orden/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { inShort, overRead } from '../../../../../test/look'
import { safeName } from '../../../platform/src/api'
import { staleSnapshots } from '../../../snapshots/src/api'
import { InternalFolder } from '../internal/folder'
import { MemoryBytes, mountFolder } from '../internal/memory'
import { internalInvoke } from '../internal/route'
import { webInvoke } from './commands'

vi.mock('../../../crate/src/native', () => ({
  asked: (command: string) =>
    command === 'list_trash' ? Promise.resolve([]) : Promise.reject(new Error(`${command} went to the disk`)),
}))
type Body = string | { base64: string } | null
type Files = Record<string, Body>
type Step = [command: string, args: Record<string, unknown>, answer?: unknown]
interface Case {
  name: string
  spaces?: true
  only?: 'store' | 'disk'
  given: Files
  steps: Step[]
  after: Files
  trash?: Files
}
interface Rules {
  names: Record<string, string | null>
  sweeps: { keeps: string; days: number; minutes: number[][]; goes: number[][] }[]
}
interface Listed {
  path: string
  is_dir: boolean
  paper?: boolean
  children: Listed[]
}
const TABLE = new URL('../../test/file-commands.json', import.meta.url)
const cases = (JSON.parse(readFileSync(TABLE, 'utf8')) as Case[]).filter((one) => one.only !== 'disk')
const rules = JSON.parse(readFileSync(new URL('../../test/rules.json', import.meta.url), 'utf8')) as Rules
const PATHS = new Set(['path', 'root', 'from', 'to'])
const encoder = new TextEncoder()
const bytesOf = (body: Body) =>
  typeof body === 'string'
    ? encoder.encode(body)
    : Uint8Array.from(atob(body?.base64 ?? ''), (one) => one.charCodeAt(0))
function bodyOf(bytes: Uint8Array): Body {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return { base64: btoa(String.fromCharCode(...bytes)) }
  }
}
async function filesUnder(invoke: Invoke, root: string): Promise<Files> {
  const options = { every: true, papers: true, showHidden: true }
  const out: Files = {}
  const walk = async (one: Listed) => {
    if (one.is_dir) for (const child of one.children) await walk(child)
    const rel = one.path.slice(root.length + 1)
    if (one.is_dir && rel && !one.children.length) out[`${rel}/`] = null
    if (!one.is_dir) out[rel] = bodyOf(new Uint8Array(await invoke('read_file', { path: one.path })))
  }
  await walk(await invoke('read_tree', { root, options }))
  return out
}
const STAMP: Step[0] = 'file_stamp'
const FIELDS = new Set(['token', 'id', 'from', 'path', 'trashedAt', 'taken_at', 'modified', 'created'])
const lines = (folder: Listed, root: string): string[] =>
  folder.children.flatMap((one) => [
    `${one.path.slice(root.length + 1)}${one.is_dir ? '/' : one.paper ? ' with its paper' : ''}`,
    ...lines(one, root),
  ])
function told(answer: unknown, root: string): unknown {
  if (typeof answer === 'string') return `${answer}/`.startsWith(`${root}/`) ? answer.slice(root.length + 1) : answer
  if (typeof answer !== 'object' || answer === null) return answer ?? null
  if (answer instanceof ArrayBuffer) return bodyOf(new Uint8Array(answer))
  if (Array.isArray(answer)) return answer.map((one) => told(one, root))
  if ('children' in answer) return lines(answer as Listed, root).join(', ')
  const kept = Object.entries(answer).filter(([key]) => !FIELDS.has(key))
  return Object.fromEntries(kept.map(([key, value]) => [key, told(value, root)]))
}
async function follow(invoke: Invoke, { given, steps }: Case, root: string) {
  for (const [rel, body] of Object.entries(given)) {
    if (rel.endsWith('/')) await invoke('create_folder', { path: `${root}/${rel}` })
    else await overRead(invoke, 'write_bytes', { path: `${root}/${rel}`, bytes: bytesOf(body) })
  }
  let token: unknown
  let id: unknown
  let versions: { path: string }[] = []
  for (const [command, args, answer = null] of steps) {
    const stamped = async (named: string): Promise<[string, number]> => {
      const rel = named.replace(/^~/, '')
      const path = `${root}/${String(args.path)}/${rel}`
      const stamp = await invoke<{ modified: number } | null>(STAMP, { path })
      return [rel, (stamp?.modified ?? 0) + Number(named !== rel)]
    }
    const names = Array.isArray(args.held) ? args.held.map(String) : []
    const held = Object.fromEntries(await Promise.all(names.map(stamped)))
    const sent = Object.entries(args).map(([key, value]) => {
      if (key === 'held') return [key, held]
      if (Array.isArray(value) && typeof value[1] === 'number') return [key, String(value[0]).repeat(value[1])]
      if (key === 'path' && typeof value === 'number') return [key, versions[value]?.path]
      if (PATHS.has(key) && command !== 'read_theme') return [key, `${root}/${String(value)}`]
      if (key === 'bytes') return [key, encoder.encode(String(value))]
      if (value === 'read') return [key, { token }]
      const fresh = key === 'was' && (value as { fresh?: string } | null)?.fresh
      if (fresh) return [key, { ...(value as object), fresh: `${root}/${fresh}` }]
      return [key, value === 'binned' ? id : value]
    })
    const step = `${command} ${JSON.stringify(args)}`
    const whole = typeof answer === 'object' && answer !== null && 'took' in answer
    const ask = whole ? invoke : inShort(invoke)
    const said = await ask<unknown>(command, Object.fromEntries(sent) as Record<string, unknown>).catch(() => ({
      refused: true,
    }))
    expect(told(said, root), step).toEqual(answer)
    if (command === 'list_snapshots') versions = said as typeof versions
    const look = (whole ? (said as Took).now : said) as Partial<Extract<Read, { kind: 'text' }>> | null
    if (look?.token) ({ token } = look)
    const entry = said as { id?: unknown; trashedAt?: number } | null
    if (entry?.trashedAt) ({ id } = entry)
  }
}
const stops: (() => void)[] = []
afterEach(async () => {
  for (const stop of stops.splice(0)) stop()
  await new Promise((done) => (indexedDB.deleteDatabase('orden').onsuccess = done))
})
async function kept() {
  const bytes = new MemoryBytes()
  let moment = 0
  const world = {
    now: () => (moment += 1),
    key: () => crypto.randomUUID(),
    foldsCase: true,
    formerGoes: () => Promise.resolve(true),
  }
  const folder = await InternalFolder.open('kept', bytes, world)
  stops.push(mountFolder('/kept', '/web', folder))
  return { bytes, folder }
}
const tokenIn = ({ now }: Took) => {
  const token = 'token' in now ? now.token : undefined
  return typeof token === 'function' ? token() : token
}
const STORES: [string, typeof webInvoke, string][] = [
  ['the browser store', webInvoke, '/Space'],
  ['a space Orden keeps', internalInvoke, '/kept'],
]
test.each(STORES)('two new folders asked for at once in %s are two (lxorb/orden-issues#3406)', async (_, ask, root) => {
  if (root === '/kept') await kept()
  const made = await Promise.all([1, 2].map(() => ask('fresh_folder', { path: `${root}/New folder` })))
  expect(made).toEqual([`${root}/New folder`, `${root}/New folder 2`])
})
test.each(STORES)('the answer to a write in %s speaks of its own words, not of a later write', async (_, ask, root) => {
  if (root === '/kept') await kept()
  else await webInvoke('create_folder', { path: root })
  const path = `${root}/a.md`
  const write = (content: string, was: unknown) => ask<Took>('write_note', { path, content, was, arrived: true })
  const [mine, theirs] = await Promise.all([write('mine', 'none'), write('theirs', { token: () => 'mine' })])
  expect([mine.took, theirs.took]).toEqual([true, true])
  expect([tokenIn(mine), tokenIn(theirs)]).toEqual(['mine', 'theirs'])
  const token = 'token' in mine.now ? mine.now.token : undefined
  const thrown = await ask<Took>('trash_item', { path, kind: 'note', alone: true, arrived: true, was: { token } })
  expect(thrown.took).toBe(false)
  const long = `${'x'.repeat(9000)}\r\n`
  const wide = new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([0x68, 0x69]).buffer)])
  for (const args of [
    { content: '\ufeffone\r\ntwo\r\n' },
    { content: 'one\ntwo\n' },
    { bytes: wide },
    { content: long },
    { content: `${long}two\n` },
  ]) {
    const { token: now } = await ask<{ token: unknown }>('look_note', { path })
    const over = { path, was: { token: now }, arrived: true, ...args }
    const said = await ask<Took>('bytes' in args ? 'write_bytes' : 'write_note', over)
    const there = await ask<Read>('look_note', { path })
    expect(said.took).toBe(true)
    expect(tokenIn(said)).toBe(tokenIn({ took: true, now: there }))
  }
})
test('a space is called what the table the desktop is held to says', () => {
  for (const [asked, called] of Object.entries(rules.names)) expect(safeName(asked), asked).toBe(called)
})
test.each(rules.sweeps)('the sweep of old versions keeps $keeps', ({ days, minutes, goes }) => {
  const moments = (all: number[][]) => all.map((one) => one.map((minute) => minute * 60_000))
  expect(staleSnapshots(moments(minutes), days)).toEqual(moments(goes))
})
describe('the commands on files answer as the table the desktop is held to', () => {
  test.each(cases)('in the browser store: $name', async (one) => {
    const root = one.spaces ? '' : '/Space'
    if (root) await webInvoke('create_folder', { path: root })
    await follow(webInvoke, one, root)
    const left = Object.entries(await filesUnder(webInvoke, root)).filter(([rel]) => !rel.startsWith('.trash/'))
    expect(Object.fromEntries(left)).toEqual(one.after)
    const trash: Files = {}
    for (const [path, body] of Object.entries(await filesUnder(webInvoke, '/.trash').catch(() => ({}))))
      trash[path.replace(/^[^/]+\//, '')] = body
    expect(trash).toEqual(one.trash ?? {})
  })
  test.each(cases.filter((one) => !one.spaces))('in a space Orden keeps: $name', async (one) => {
    const { bytes, folder } = await kept()
    await follow(internalInvoke, one, '/kept')
    expect(await filesUnder(internalInvoke, '/kept')).toEqual(one.after)
    const trash: Files = {}
    for (const { name, held } of await folder.trash()) {
      for (const [rest, { key }] of held)
        if (key) trash[`${name}${rest}`] = bodyOf(bytes.blobs.get(key) ?? encoder.encode())
    }
    expect(trash).toEqual(one.trash ?? {})
  })
})

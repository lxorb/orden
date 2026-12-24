import { among, chunks } from './bound'
import { now } from './crypto'
import { note as noted } from './failed'
import { wait } from './steady'
import type { Env } from './types'

const AT_ONCE = 5
const UNTIL_NEXT_WRITE = 1100
export function versionKey(hash: string): string {
  return `versions/${hash}`
}
export async function bodyOf(env: Env, hash: string): Promise<string | null> {
  const object = await env.NOTES.get(versionKey(hash))
  return object ? await object.text() : null
}
const isStored = async (env: Env, hash: string) => (await env.NOTES.head(versionKey(hash))) !== null
async function storeBody(env: Env, hash: string, body: string | ArrayBuffer): Promise<void> {
  const put = () => env.NOTES.put(versionKey(hash), body)
  try {
    await put()
  } catch {
    if (await isStored(env, hash)) return
    await wait(UNTIL_NEXT_WRITE)
    await put()
  }
}
const WHILE_STORING = 60 * 60 * 1000
export async function putOwed(env: Env, keys: readonly string[], put: () => Promise<unknown>): Promise<void> {
  await env.DB.prepare(
    `insert into leftovers (what, since) select value, ?2 from json_each(?1) where true
     on conflict(what) do update set since = excluded.since`,
  )
    .bind(JSON.stringify(keys), now() + WHILE_STORING)
    .run()
  await put()
}
export async function storedFirst<T>(
  env: Env,
  hash: string,
  text: string,
  writeRow: () => Promise<T | null>,
): Promise<T | null> {
  await storeBody(env, hash, text)
  let written: T | null = null
  try {
    written = await writeRow()
    return written
  } finally {
    const settled = written === null ? leaveToSweep(env, hash) : storeIfForgotten(env, hash, text)
    await settled.catch((error: unknown) => {
      noted(`body ${hash}`, error, null)
    })
  }
}
async function leaveToSweep(env: Env, hash: string): Promise<void> {
  await env.DB.prepare('insert or ignore into leftovers (what, since) values (?, ?)')
    .bind(versionKey(hash), now())
    .run()
}
async function storeIfForgotten(env: Env, hash: string, text: string): Promise<void> {
  if (!(await isStored(env, hash))) await storeBody(env, hash, text)
}
async function namedOf(env: Env, hashes: readonly string[]): Promise<Set<string>> {
  const rows = await among<{ hash: string }>(
    env,
    hashes,
    'select distinct hash from note_versions where hash in (select value from json_each(?1))',
  )
  return new Set(rows.map((row) => row.hash))
}
export async function forgetBodies(env: Env, hashes: Iterable<string>): Promise<number> {
  let gone = 0
  for (const some of chunks([...new Set(hashes)], AT_ONCE)) {
    const named = await namedOf(env, some)
    const bodies = new Map<string, ArrayBuffer>()
    const read = async (hash: string) => {
      const object = await env.NOTES.get(versionKey(hash))
      if (object) bodies.set(hash, await object.arrayBuffer())
    }
    await Promise.all(some.filter((hash) => !named.has(hash)).map(read))
    if (!bodies.size) continue
    try {
      await env.NOTES.delete([...bodies.keys()].map(versionKey))
      gone += bodies.size
    } finally {
      const namedSince = await namedOf(env, [...bodies.keys()])
      for (const [hash, body] of bodies) if (namedSince.has(hash)) await storeBody(env, hash, body)
    }
  }
  return gone
}

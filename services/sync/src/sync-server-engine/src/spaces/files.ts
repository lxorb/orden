import { Hono } from 'hono'
import {
  among,
  type Env,
  isHash,
  isObject,
  listIn,
  LONGEST_PATH,
  NOT_AN_OBJECT,
  objectBody,
  type SpaceFile,
  staysInside,
  type Variables,
} from '../../../sync-server/src/api'
import { fits, writeColumn } from './columns'
import { atLeast, spaceOf } from './space'

const MOST = 200
const KEPT = /\.pdf$/i
const DRESSING = new Set(['publish.css', 'publish.js'])
const isDressing = (path: string) => DRESSING.has(path.toLowerCase())
function wrong(one: unknown): string | null {
  if (!isObject(one)) return 'a file must be an object'
  const { path, hash } = one
  if (typeof path !== 'string' || !path || path.length > LONGEST_PATH) {
    return `a file's path must be text of at most ${LONGEST_PATH} characters`
  }
  if (typeof hash !== 'string' || !isHash(hash.toLowerCase())) return "a file's hash must be the hash of its contents"
  if (!staysInside(path)) return 'a file sits inside its own space'
  return KEPT.test(path) || isDressing(path) ? null : 'only PDFs, publish.css and publish.js are kept beside the notes'
}
const plain = ({ path, hash }: SpaceFile): SpaceFile => ({ path, hash: hash.toLowerCase() })
export function readSpaceFiles(raw: string): SpaceFile[] {
  return (listIn(raw) ?? [])
    .filter((one): one is SpaceFile => wrong(one) === null)
    .map(plain)
    .slice(0, MOST)
}
export const spaceFiles = new Hono<{ Bindings: Env; Variables: Variables }>()
spaceFiles.put('/:id/files', atLeast('write'), async (context) => {
  const who = context.get('who')
  const space = spaceOf(context)
  const body = await objectBody(context)
  if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
  const sent = body.files
  if (!Array.isArray(sent)) return context.json({ error: 'files must be a list' }, 400)
  if (sent.length > MOST) return context.json({ error: `files holds at most ${MOST} entries` }, 400)
  const problem = sent.map(wrong).find((one) => one !== null)
  if (problem) return context.json({ error: problem }, 400)
  const asked = (sent as SpaceFile[]).map(plain).filter((one) => space.role === 'owner' || !isDressing(one.path))
  const already = readSpaceFiles(space.files)
  const serving = new Set(already.map((one) => one.hash))
  const mine = await among<{ hash: string }>(
    context.env,
    who.kind === 'user' ? [...new Set([...asked, ...already].map((one) => one.hash))] : [],
    'select hash from blobs where user_id = ?2 and hash in (select value from json_each(?1))',
    who.kind === 'user' ? who.user.id : '',
  )
  const held = new Set(mine.map((one) => one.hash))
  const there = (one: SpaceFile) => held.has(one.hash) || serving.has(one.hash)
  const kept = asked.filter(there)
  const missing = [...new Set(asked.filter((one) => !there(one)).map((one) => one.hash))]
  const named = new Set(kept.map((one) => one.path))
  const files = [...kept, ...already.filter((one) => !held.has(one.hash) && !named.has(one.path))]
  const written = JSON.stringify(files)
  if (!fits(written, 'files')) return context.json({ error: 'that is more files than a space keeps' }, 413)
  await writeColumn(context.env, 'files', space.id, written)
  return context.json({ files, missing })
})

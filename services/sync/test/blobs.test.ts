import { diagramKey } from '@orden/markdown/diagrams'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { call, file, joined, type Reply, signIn, stored, eraseNow, type TestEnv, testEnv } from './harness'
import { sweepLeftovers } from '../src/sync-server-engine/src/leftovers'
import { QUOTA } from '../src/sync-server/src/storage'

const ME = 'a@b.dev'
const HASH = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const JS = 'text/javascript'
const SVG = 'image/svg+xml'
const PDF = 'application/pdf'
interface Contents {
  bytes: Uint8Array
  hash: string
}
let env: TestEnv
let token: string
let start: number
const sized = (size: number) => file(size, 7)
const words = (text: string): Contents => {
  const bytes = new TextEncoder().encode(text)
  return { bytes, hash: createHash('sha256').update(bytes).digest('hex') }
}
const DRAWING = words('<svg xmlns="http://www.w3.org/2000/svg"/>').bytes
const ask = <T = Reply>(as: string, method: string, path: string, body?: object) =>
  call<T>(env, path, { method, token: as, ...(body && { body }) })
const usage = async (as = token) => (await ask(as, 'GET', '/v1/usage')).json
const used = async (as = token) => (await usage(as)).used
const makeSpace = async (as: string, name = 'Theirs'): Promise<string> =>
  (await ask(as, 'POST', '/v1/spaces', { name })).json.space.id
const make = async (space: string, path: string, content: string): Promise<string> =>
  (await ask(token, 'POST', `/v1/spaces/${space}/notes`, { path, content })).json.note.id
const shown = (hash: string) => `![](https://orden.so/i/${hash}.png)`
const rowsOf = (hash: string) => env.db.prepare('select user_id, type from blobs where hash = ?').all(hash)
const userOf = (email: string) =>
  (env.db.prepare('select id from users where email = ?').get(email) as { id: string }).id
const holdRow = (hash: string, size: number, type = 'image/png') =>
  env.db
    .prepare('insert into blobs (hash, user_id, size, type, created_at) values (?, ?, ?, ?, 1)')
    .run(hash, userOf(ME), size, type)
const fill = (size: number) => holdRow(OTHER, size)
const giveBack = async (hash: string, as = token) => (await ask(as, 'DELETE', `/v1/blobs/${hash}`)).status
const kept = async (hash: string) => {
  const found = await env.NOTES.get(`blobs/${hash}`)
  return found && { bytes: new Uint8Array(await found.arrayBuffer()), type: found.httpMetadata?.contentType }
}
async function afterTheNight(): Promise<string[]> {
  vi.useFakeTimers({ now: Date.now() + 24 * 60 * 60 * 1000, toFake: ['Date'] })
  await sweepLeftovers(env)
  vi.useRealTimers()
  return env.keys()
}
function upload(
  { hash, bytes }: Contents,
  {
    token: as = token,
    type = 'image/png',
    route = '/v1/blobs',
    headers = {},
  }: { token?: string; type?: string; route?: string; headers?: Record<string, string> } = {},
) {
  return call(env, `${route}/${hash}`, {
    method: 'PUT',
    token: as,
    raw: bytes,
    headers: { 'content-type': type, ...headers },
  })
}
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, ME)
  start = await used()
})
describe('bytes whose upload stops before they are written down', () => {
  const key = `blobs/${sized(4096).hash}`
  const stops = async () => {
    env.justBefore(/insert into blobs/, () => {
      throw new Error('the server stopped')
    })
    expect((await upload(sized(4096))).status).toBe(500)
    expect(env.keys()).toContain(key)
  }
  test('are gone after the night', async () => {
    await stops()
    await sweepLeftovers(env)
    expect(env.keys()).toContain(key)
    expect(await afterTheNight()).not.toContain(key)
  })
  test('stay once they are sent again', async () => {
    await stops()
    expect((await upload(sized(4096))).status).toBe(201)
    expect(env.db.prepare("select what from leftovers where what like 'blobs/%'").all()).toEqual([])
    expect(await afterTheNight()).toContain(key)
  })
})
describe('storing an image', () => {
  test('keeps it and says so, and the second time is free, because the hash is the same picture', async () => {
    const first = await upload(sized(4096))
    expect([first.status, first.json.stored]).toEqual([201, true])
    const again = await upload(sized(4096))
    expect([again.status, again.json.stored]).toEqual([200, false])
    expect(await used()).toBe(start + 4096)
  })
  test('the same picture offered twice at once is one row', async () => {
    env.justBefore(/insert into blobs/, () => holdRow(sized(4096).hash, 4096))
    expect((await upload(sized(4096))).status).not.toBe(500)
    expect(rowsOf(sized(4096).hash)).toHaveLength(1)
    expect(await used()).toBe(start + 4096)
  })
  test('refuses what is no image, a name that is no hash, and an upload that is too big before its body is read', async () => {
    expect((await upload(sized(32), { type: 'application/zip' })).status).toBe(415)
    expect((await upload({ bytes: new Uint8Array(32), hash: 'not-a-hash' })).status).toBe(400)
    expect(await giveBack('not-a-hash')).toBe(400)
    expect(await giveBack('%2e%2e%2fspaces%2fsomebody-else')).toBe(400)
    const headers = { 'content-length': String(64 * 1024 * 1024) }
    expect((await upload({ bytes: new Uint8Array(8), hash: HASH }, { headers })).status).toBe(413)
  })
  test('needs a session', async () => {
    const headers = { 'content-type': 'image/png' }
    const response = await call(env, `/v1/blobs/${HASH}`, { method: 'PUT', raw: new Uint8Array(8), headers })
    expect(response.status).toBe(401)
  })
})
describe('bytes under a hash that is not theirs', () => {
  const real = file(64, 1)
  const wrong = { bytes: file(64, 2).bytes, hash: real.hash }
  let stranger: string
  beforeEach(async () => {
    stranger = await signIn(env, 'c@d.dev')
  })
  test('are refused', async () => {
    expect((await upload(wrong)).status).toBe(400)
    expect(rowsOf(real.hash)).toEqual([])
  })
  test('never replace the copy another account already keeps', async () => {
    await upload(real, { type: JS })
    await upload(wrong, { token: stranger, type: 'text/html' })
    await upload(real, { token: stranger })
    expect(await kept(real.hash)).toEqual({ bytes: real.bytes, type: JS })
  })
  test('are replaced by the bytes the hash names when those arrive', async () => {
    await env.NOTES.put(`blobs/${real.hash}`, wrong.bytes, { httpMetadata: { contentType: SVG } })
    holdRow(real.hash, 64, SVG)
    expect((await upload(real, { token: stranger })).status).toBe(201)
    expect(await kept(real.hash)).toEqual({ bytes: real.bytes, type: 'image/png' })
  })
  test('as a diagram, are kept under its name but never over one already drawn', async () => {
    const hash = 'd'.repeat(64)
    expect((await upload({ bytes: DRAWING, hash }, { type: SVG })).status).toBe(201)
    const { bytes } = words('<svg xmlns="http://www.w3.org/2000/svg"><text>no</text></svg>')
    await upload({ bytes, hash }, { token: stranger, type: SVG })
    expect(await kept(hash)).toEqual({ bytes: DRAWING, type: SVG })
    expect(rowsOf(hash)).toHaveLength(1)
  })
  test('as a diagram, are kept where the store takes nothing that is to be put only once', async () => {
    const put = env.NOTES.put.bind(env.NOTES)
    env.NOTES.put = ((...all: Parameters<typeof put>) =>
      all[2]?.onlyIf ? Promise.resolve(null) : put(...all)) as typeof put
    const { hash } = words('a fence nobody has drawn yet')
    expect((await upload({ bytes: DRAWING, hash }, { type: SVG })).status).toBe(201)
    expect(await kept(hash)).toEqual({ bytes: DRAWING, type: SVG })
  })
  test('as a diagram with its fence, are kept only under the name that fence makes, which is no file’s name', async () => {
    const space = (env.db.prepare('select id from spaces where user_id = ?').get(userOf(ME)) as { id: string }).id
    const fence = { space, language: 'mermaid', scheme: 'light', code: 'graph TD\n  A --> B' }
    const key = await diagramKey(space, fence.language, fence.code, 'light')
    const put = async (hash: string, said: Record<string, string>, as = token) => {
      const headers = { 'x-orden-diagram': new URLSearchParams(said).toString() }
      return (await upload({ bytes: DRAWING, hash }, { token: as, type: SVG, headers })).status
    }
    expect(await put('d'.repeat(64), fence)).toBe(400)
    expect(await put(key, { ...fence, code: 'graph TD\n  A --> C' })).toBe(400)
    expect(await put(key, fence, stranger)).toBe(400)
    expect(env.db.prepare('select hash from blobs where type = ?').all(SVG)).toEqual([])
    expect(await put(key, fence)).toBe(201)
    const { bytes } = words(`nib/diagram/v1\n${space}\nmermaid\nlight\n${fence.code}`)
    for (const [route, type] of [
      ['/v1/blobs', JS],
      ['/v2/blobs', JS],
      ['/v1/blobs', SVG],
    ] as const) {
      expect((await upload({ bytes, hash: key }, { token: stranger, route, type })).status).toBe(400)
    }
    expect(await kept(key)).toEqual({ bytes: DRAWING, type: SVG })
    expect(rowsOf(key)).toHaveLength(1)
  })
})
describe('serving an image', () => {
  const picture = sized(64)
  const get = (name: string, as?: string, host?: string) =>
    call(env, `/i/${name}`, { ...(as && { token: as }), ...(host && { host }) })
  test('hands it back to the account that keeps it, and to nobody else, for its browser alone to keep', async () => {
    await upload(picture)
    expect((await get(`${picture.hash}.png`)).status).toBe(404)
    expect((await get(`${picture.hash}.png`, await signIn(env, 'stranger@b.dev'))).status).toBe(404)
    expect((await get(`${OTHER}.png`, token)).status).toBe(404)
    const { headers } = await get(`${picture.hash}.png`, token)
    expect(headers.get('cache-control')).toMatch(/^private/)
    expect(headers.get('vary')).toMatch(/authorization/i)
  })
  test('hands it back by its bare hash on every host a note may name it by, old ones too (#2451)', async () => {
    await upload(picture)
    for (const host of ['orden.so', 'api.orden.so', 'nibeditor.com', 'www.nibeditor.com']) {
      for (const name of [picture.hash, `${picture.hash}.png`, picture.hash.toUpperCase()]) {
        const response = await get(name, token, host)
        expect(response.status, `${host}/i/${name}`).toBe(200)
        expect(response.headers.get('content-type')).toBe('image/png')
      }
    }
  })
  test('is served as the picture it is when the same bytes first came up as a plain file (#2451)', async () => {
    const served = async () => {
      const { status, headers } = await get(picture.hash, token)
      return status === 200 ? headers.get('content-type') : status
    }
    const typed = (type: string) => env.db.prepare('update blobs set type = ? where hash = ?').run(type, picture.hash)
    const plain = 'application/octet-stream'
    expect((await upload(picture, { route: '/v2/blobs', type: plain })).status).toBeLessThan(300)
    expect(await served()).toBe(404)
    typed('image/png')
    expect(await served()).toBe('image/png')
    typed(plain)
    expect(await served()).toBe(404)
    await upload(picture)
    expect(await served()).toBe('image/png')
    expect((await kept(picture.hash))?.type).toBe('image/png')
    expect(rowsOf(picture.hash)).toEqual([expect.objectContaining({ type: 'image/png' })])
  })
  test('is no longer done for what an old site was dressed in, since no published note embeds it', async () => {
    const space = await makeSpace(token, 'Field notes')
    await make(space, 'Hello.md', '# Hello\n')
    await upload(picture, { type: JS })
    await ask(token, 'PUT', `/v1/spaces/${space}/files`, { files: [{ path: 'publish.js', hash: picture.hash }] })
    for (const host of ['field.orden.so', 'orden.so']) {
      expect((await get(`${picture.hash}.js`, undefined, host)).status).toBe(404)
    }
  })
})
describe('giving an image back', () => {
  const picture = sized(2048)
  test('stops it counting, and leaves it served while another account still keeps it', async () => {
    const other = await signIn(env, 'other@b.dev')
    await upload(picture)
    await upload(picture, { token: other })
    await giveBack(picture.hash)
    expect(await used()).toBe(start)
    expect((await ask(other, 'GET', `/i/${picture.hash}.png`)).status).toBe(200)
  })
  describe.each(['/v1/blobs', '/v2/blobs'])('while another account stores the same bytes on %s', (route) => {
    let other: string
    beforeEach(async () => {
      other = await signIn(env, 'other@b.dev')
      await upload(picture, { token: other })
    })
    function once(method: 'get' | 'put', after: () => Promise<unknown>) {
      const bucket = env.NOTES as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
      const real = bucket[method]!.bind(bucket)
      bucket[method] = async (...args) => {
        const done = await real(...args)
        if (args[0] === `blobs/${picture.hash}`) {
          bucket[method] = real
          await after()
        }
        return done
      }
    }
    test.each([
      ['the last other holder gives them back', 'get', () => giveBack(picture.hash, other)],
      ['a give-back deletes them', 'put', () => env.NOTES.delete(`blobs/${picture.hash}`)],
    ] as const)('keeps them though %s', async (_, method, after) => {
      if (method === 'put') env.db.prepare('delete from blobs where hash = ?').run(picture.hash)
      let happened = false
      once(method, async () => {
        happened = true
        await after()
      })
      expect((await upload(picture, { route })).status).toBe(201)
      expect(happened).toBe(true)
      expect(await kept(picture.hash)).not.toBeNull()
    })
  })
  describe('used in a space somebody else owns', () => {
    const OWNER = 'owner@b.dev'
    let owner: string
    let theirs: string
    const paperOf = async (id: string) => (await ask(owner, 'GET', `/v1/notes/${id}/paper`)).status
    const holders = (hash: string) => (rowsOf(hash) as { user_id: string }[]).map((one) => one.user_id)
    async function givePaper(text: string): Promise<{ note: string; hash: string }> {
      const note = await make(theirs, 'L.pages', '{}')
      const paper = words(text)
      expect((await upload(paper, { type: PDF })).status).toBe(201)
      await ask(token, 'PUT', `/v1/notes/${note}/paper`, { hash: paper.hash })
      expect(await paperOf(note)).toBe(200)
      return { note, hash: paper.hash }
    }
    beforeEach(async () => {
      owner = await signIn(env, OWNER)
      theirs = await makeSpace(owner)
      await joined(env, owner, theirs, ME, 'write', { as: token })
    })
    test('hands it to the owner of that space, rather than deleting it', async () => {
      await upload(picture)
      await make(theirs, 'N.md', shown(picture.hash))
      const paper = await givePaper('%PDF-1.4\ngiven back\n%%EOF\n')
      await ask(owner, 'DELETE', `/v1/spaces/${theirs}/share/members/a%40b.dev`)
      for (const hash of [picture.hash, paper.hash]) {
        expect(await giveBack(hash)).toBe(200)
        expect(holders(hash)).toEqual([userOf(OWNER)])
      }
      expect(await stored(env, picture.hash)).toBe(200)
      expect(await paperOf(paper.note)).toBe(200)
      expect(await used()).toBe(start)
    })
    test('hands it over even while a stranger holds the same bytes as something else', async () => {
      const stranger = await signIn(env, 'stranger@b.dev')
      await upload(picture)
      await make(theirs, 'N.md', shown(picture.hash))
      expect((await upload(picture, { token: stranger, type: PDF })).status).toBe(201)
      await giveBack(picture.hash)
      await giveBack(picture.hash, stranger)
      expect(await stored(env, picture.hash)).toBe(200)
    })
    test('hands it over from a note the sweep has not read yet', async () => {
      await upload(picture)
      const note = await make(theirs, 'N.md', shown(picture.hash))
      env.db.prepare('delete from note_pictures where note_id = ?').run(note)
      env.db.prepare('update notes set front_rev = 1 where id = ?').run(note)
      await giveBack(picture.hash)
      expect(await stored(env, picture.hash)).toBe(200)
      expect(await used()).toBe(start)
    })
    test('keeps it rather than guessing while a space it writes in is unread', async () => {
      const add = env.db.prepare(
        `insert into notes (id, space_id, path, seq, updated_at, size, hash, front_rev)
         values (?, ?, ?, ?, 1, 5, 'h', 1)`,
      )
      for (let at = 0; at < 260; at++) add.run(`old${at}`, theirs, `old${at}.md`, 1000 + at)
      const before = await used(owner)
      await upload(picture)
      expect(await giveBack(picture.hash)).toBe(409)
      expect(await used(owner)).toBe(before)
      expect(rowsOf(picture.hash)).toHaveLength(1)
    })
    test('leaves the paper a writer gave with the owner when the writer deletes their account', async () => {
      const paper = await givePaper('%PDF-1.4\nthe lecture\n%%EOF\n')
      await eraseNow(env, { id: userOf(ME), email: ME })
      await sweepLeftovers(env)
      expect(await paperOf(paper.note)).toBe(200)
      expect(holders(paper.hash)).toEqual([userOf(OWNER)])
    })
  })
  test('and deletes it when only its own notes show it', async () => {
    await upload(picture)
    await make(await makeSpace(token), 'N.md', shown(picture.hash))
    await giveBack(picture.hash)
    expect(env.keys()).not.toContain(`blobs/${picture.hash}`)
  })
})
describe('the quota', () => {
  test('counts notes as well as images, one in Recently deleted too, whose bytes are still kept', async () => {
    const note = await make(await makeSpace(token), 'a.md', 'x'.repeat(5000))
    await upload(sized(1500))
    expect(await usage()).toEqual({ used: start + 6500, limit: QUOTA })
    await ask(token, 'DELETE', `/v1/notes/${note}`)
    expect(await used()).toBe(start + 6500)
    await ask(token, 'DELETE', `/v1/trash/notes/${note}`)
    expect(await used()).toBe(start + 1500)
  })
  test('is counted per account', async () => {
    const other = await signIn(env, 'other@b.dev')
    const before = await used(other)
    await upload(sized(4096))
    expect(await used(other)).toBe(before)
  })
  test('lets one of two uploads through when only one fits, however they land', async () => {
    const size = 4096
    const first = file(size, 1)
    fill(QUOTA - start - size - 1)
    env.justBefore(/insert into blobs/, () => holdRow(file(size, 2).hash, size))
    expect((await upload(first)).status).toBe(507)
    expect(rowsOf(first.hash)).toEqual([])
    expect(await afterTheNight()).not.toContain(`blobs/${first.hash}`)
    expect(await used()).toBeLessThanOrEqual(QUOTA)
  })
})
describe('an account with a storage limit of its own', () => {
  const limitTo = (email: string, limit: number | null) =>
    env.db.prepare('update users set storage_limit = ? where email = ?').run(limit, email)
  test.each([
    ['above the default', QUOTA + 4096, QUOTA + 4096],
    ['below the default', 100_000, 100_000],
    ['of none, which is the default', null, QUOTA],
  ])('%s, is told it and held to it', async (_, own, limit) => {
    limitTo(ME, own)
    expect(await usage()).toEqual({ used: start, limit })
    fill(limit - start - 1000)
    expect((await upload(file(1001, 1))).status).toBe(507)
    expect((await upload(file(1000, 2))).status).toBe(201)
  })
  test('is held to it by the write itself, when another upload lands first', async () => {
    limitTo(ME, start + 5000)
    env.justBefore(/insert into blobs/, () => fill(4000))
    expect((await upload(sized(1001))).status).toBe(507)
    expect(await afterTheNight()).not.toContain(`blobs/${sized(1001).hash}`)
  })
  test('leaves every other account at the default', async () => {
    const other = await signIn(env, 'other@b.dev')
    limitTo(ME, 1)
    expect((await usage(other)).limit).toBe(QUOTA)
    expect((await upload(sized(1000), { token: other })).status).toBe(201)
  })
  test('holds the notes others write in its spaces to it, and the files they send to theirs', async () => {
    const WRITER = 'writer@b.dev'
    const space = await makeSpace(token)
    const writer = await joined(env, token, space, WRITER, 'write')
    const note = async (path: string) =>
      (await ask(writer, 'POST', `/v1/spaces/${space}/notes`, { path, content: 'x'.repeat(1000) })).status
    const send = async ({ bytes, hash }: Contents) =>
      (await call(env, `/v2/blobs/${hash}?space=${space}`, { method: 'PUT', token: writer, raw: bytes })).status
    const full = (await used()) + 1000
    limitTo(ME, full)
    limitTo(WRITER, 0)
    expect(await note('one.md')).toBe(201)
    expect(await send(sized(1000))).toBe(507)
    expect(await usage()).toEqual({ used: full, limit: full })
    limitTo(WRITER, QUOTA * 2)
    expect(await note('two.md')).toBe(507)
    expect(await send(sized(1000))).toBe(201)
  })
})

import { diagramKey } from '@orden/markdown/diagrams'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { call, file, joined, signIn, stored, type TestEnv, testEnv } from './harness'
import { QUOTA } from '../src/sync-server/src/storage'

let env: TestEnv
let token: string
let start: number
const HASH = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const sized = (size: number) => file(size, 7)
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
  start = (await call(env, '/v1/usage', { token })).json.used
})
afterEach(() => env.close())
function upload(contents: { bytes: Uint8Array; hash: string }, options: { token?: string; type?: string } = {}) {
  return call(env, `/v1/blobs/${contents.hash}`, {
    method: 'PUT',
    token: options.token ?? token,
    raw: contents.bytes,
    headers: { 'content-type': options.type ?? 'image/png' },
  })
}
describe('storing an image', () => {
  test('keeps it and says so', async () => {
    const response = await upload(sized(1024))
    expect(response.status).toBe(201)
    expect(response.json.stored).toBe(true)
  })
  test('the second time is free, because the hash is the same picture', async () => {
    await upload(sized(1024))
    const again = await upload(sized(1024))
    expect(again.status).toBe(200)
    expect(again.json.stored).toBe(false)
  })
  test('counts once however many times it is offered', async () => {
    await upload(sized(4096))
    await upload(sized(4096))
    const usage = await call(env, '/v1/usage', { token })
    expect(usage.json.used).toBe(start + 4096)
  })
  test('the same picture offered twice at once is one row', async () => {
    const owner = (env.db.prepare('select id from users limit 1').get() as { id: string }).id
    env.justBefore(/insert into blobs/, () => {
      env.db
        .prepare('insert into blobs (hash, user_id, size, type, created_at) values (?, ?, ?, ?, ?)')
        .run(sized(4096).hash, owner, 4096, 'image/png', 1)
    })
    const response = await upload(sized(4096))
    expect(response.status).not.toBe(500)
    expect(env.db.prepare('select hash from blobs where hash = ?').all(sized(4096).hash)).toHaveLength(1)
    expect((await call(env, '/v1/usage', { token })).json.used).toBe(start + 4096)
  })
  test('refuses something that is not an image', async () => {
    const response = await upload(sized(32), { type: 'application/zip' })
    expect(response.status).toBe(415)
  })
  test('refuses a name that is not a hash', async () => {
    const response = await upload({ bytes: new Uint8Array(32), hash: 'not-a-hash' })
    expect(response.status).toBe(400)
  })
  test('needs a session', async () => {
    const response = await call(env, `/v1/blobs/${HASH}`, {
      method: 'PUT',
      raw: new Uint8Array(8),
      headers: { 'content-type': 'image/png' },
    })
    expect(response.status).toBe(401)
  })
})
describe('bytes under a hash that is not theirs', () => {
  test('are refused', async () => {
    const real = file(64, 1)
    const response = await call(env, `/v1/blobs/${real.hash}`, {
      method: 'PUT',
      token,
      raw: file(64, 2).bytes,
      headers: { 'content-type': 'image/png' },
    })
    expect(response.status).toBe(400)
    expect(env.db.prepare('select hash from blobs where hash = ?').all(real.hash)).toHaveLength(0)
  })
  test('never replace the copy another account already keeps', async () => {
    const script = file(64, 1)
    await call(env, `/v1/blobs/${script.hash}`, {
      method: 'PUT',
      token,
      raw: script.bytes,
      headers: { 'content-type': 'text/javascript' },
    })
    const stranger = await signIn(env, 'c@d.dev')
    await call(env, `/v1/blobs/${script.hash}`, {
      method: 'PUT',
      token: stranger,
      raw: file(64, 2).bytes,
      headers: { 'content-type': 'text/html' },
    })
    await call(env, `/v1/blobs/${script.hash}`, {
      method: 'PUT',
      token: stranger,
      raw: script.bytes,
      headers: { 'content-type': 'image/png' },
    })
    const stored = await env.NOTES.get(`blobs/${script.hash}`)
    expect(new Uint8Array(await stored!.arrayBuffer())).toEqual(script.bytes)
    expect(stored!.httpMetadata?.contentType).toBe('text/javascript')
  })
  test('are replaced by the bytes the hash names when those arrive', async () => {
    const real = file(64, 1)
    const owner = (env.db.prepare('select id from users limit 1').get() as { id: string }).id
    await env.NOTES.put(`blobs/${real.hash}`, file(64, 2).bytes, {
      httpMetadata: { contentType: 'image/svg+xml' },
    })
    env.db
      .prepare('insert into blobs (hash, user_id, size, type, created_at) values (?, ?, ?, ?, ?)')
      .run(real.hash, owner, 64, 'image/svg+xml', 1)
    const stranger = await signIn(env, 'c@d.dev')
    const response = await call(env, `/v1/blobs/${real.hash}`, {
      method: 'PUT',
      token: stranger,
      raw: real.bytes,
      headers: { 'content-type': 'image/png' },
    })
    expect(response.status).toBe(201)
    const stored = await env.NOTES.get(`blobs/${real.hash}`)
    expect(new Uint8Array(await stored!.arrayBuffer())).toEqual(real.bytes)
    expect(stored!.httpMetadata?.contentType).toBe('image/png')
  })
  test('as a diagram, are kept under its name but never over one already drawn', async () => {
    const key = 'd'.repeat(64)
    const drawing = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const first = await call(env, `/v1/blobs/${key}`, {
      method: 'PUT',
      token,
      raw: drawing,
      headers: { 'content-type': 'image/svg+xml' },
    })
    expect(first.status).toBe(201)
    const stranger = await signIn(env, 'c@d.dev')
    await call(env, `/v1/blobs/${key}`, {
      method: 'PUT',
      token: stranger,
      raw: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><text>no</text></svg>'),
      headers: { 'content-type': 'image/svg+xml' },
    })
    const stored = await env.NOTES.get(`blobs/${key}`)
    expect(new Uint8Array(await stored!.arrayBuffer())).toEqual(drawing)
    expect(env.db.prepare('select hash from blobs where hash = ?').all(key)).toHaveLength(1)
  })
  test('as a diagram with its fence, are kept only under the name that fence makes', async () => {
    const space = (env.db.prepare('select id from spaces limit 1').get() as { id: string }).id
    const fence = { space, language: 'mermaid', scheme: 'light', code: 'graph TD\n  A --> B' }
    const key = await diagramKey(space, fence.language, fence.code, 'light')
    const drawing = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const put = (hash: string, said: Record<string, string>, as = token) =>
      call(env, `/v1/blobs/${hash}`, {
        method: 'PUT',
        token: as,
        raw: drawing,
        headers: {
          'content-type': 'image/svg+xml',
          'x-orden-diagram': new URLSearchParams(said).toString(),
        },
      })
    expect((await put('d'.repeat(64), fence)).status).toBe(400)
    expect((await put(key, { ...fence, code: 'graph TD\n  A --> C' })).status).toBe(400)
    expect((await put(key, fence, await signIn(env, 'c@d.dev'))).status).toBe(400)
    expect(env.db.prepare('select hash from blobs where type = ?').all('image/svg+xml')).toEqual([])
    expect((await put(key, fence)).status).toBe(201)
  })
  test('that spell out a diagram’s name are not the file that name holds', async () => {
    const space = (env.db.prepare('select id from spaces limit 1').get() as { id: string }).id
    const fence = { space, language: 'mermaid', scheme: 'light', code: 'graph TD\n  A --> B' }
    const key = await diagramKey(space, fence.language, fence.code, 'light')
    const drawing = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const drawn = await call(env, `/v1/blobs/${key}`, {
      method: 'PUT',
      token,
      raw: drawing,
      headers: {
        'content-type': 'image/svg+xml',
        'x-orden-diagram': new URLSearchParams(fence).toString(),
      },
    })
    expect(drawn.status).toBe(201)
    const stranger = await signIn(env, 'c@d.dev')
    const named = new TextEncoder().encode(`nib/diagram/v1\n${space}\nmermaid\nlight\n${fence.code}`)
    for (const [route, type] of [
      ['/v1/blobs', 'text/javascript'],
      ['/v2/blobs', 'text/javascript'],
      ['/v1/blobs', 'image/svg+xml'],
    ] as const) {
      const sent = await call(env, `${route}/${key}`, {
        method: 'PUT',
        token: stranger,
        raw: named,
        headers: { 'content-type': type },
      })
      expect(sent.status).toBe(400)
    }
    const stored = await env.NOTES.get(`blobs/${key}`)
    expect(new Uint8Array(await stored!.arrayBuffer())).toEqual(drawing)
    expect(stored!.httpMetadata?.contentType).toBe('image/svg+xml')
    expect(env.db.prepare('select user_id from blobs where hash = ?').all(key)).toHaveLength(1)
  })
})
describe('serving an image', () => {
  test('hands it back to the account that keeps it, and to nobody without a session', async () => {
    await upload(sized(64))
    expect((await call(env, `/i/${sized(64).hash}.png`)).status).toBe(404)
    const stranger = await signIn(env, 'stranger@b.dev')
    expect((await call(env, `/i/${sized(64).hash}.png`, { token: stranger })).status).toBe(404)
    const response = await call(env, `/i/${sized(64).hash}.png`, { token })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
  })
  test('is kept by the browser only, for that sign-in, never by a shared cache', async () => {
    await upload(sized(64))
    const response = await call(env, `/i/${sized(64).hash}.png`, { token })
    expect(response.headers.get('cache-control')).toMatch(/^private/)
    expect(response.headers.get('vary')).toMatch(/authorization/i)
  })
  test('hands it back by its bare hash on every host a note may name it by, old ones too (#2451)', async () => {
    await upload(sized(64))
    for (const host of ['orden.so', 'api.orden.so', 'nibeditor.com', 'www.nibeditor.com']) {
      for (const name of [sized(64).hash, `${sized(64).hash}.png`, sized(64).hash.toUpperCase()]) {
        const response = await call(env, `/i/${name}`, { host, token })
        expect(response.status, `${host}/i/${name}`).toBe(200)
        expect(response.headers.get('content-type')).toBe('image/png')
      }
    }
  })
  test('is served as the picture it is when the same bytes first came up as a plain file (#2451)', async () => {
    const picture = sized(64)
    const plain = await call(env, `/v2/blobs/${picture.hash}`, {
      method: 'PUT',
      token,
      raw: picture.bytes,
      headers: { 'content-type': 'application/octet-stream' },
    })
    expect(plain.status).toBeLessThan(300)
    expect((await call(env, `/i/${picture.hash}.png`, { token })).status).toBe(404)
    env.db.prepare("update blobs set type = 'image/png' where hash = ?").run(picture.hash)
    const before = await call(env, `/i/${picture.hash}`, { token })
    expect(before.status).toBe(200)
    expect(before.headers.get('content-type')).toBe('image/png')
    env.db.prepare("update blobs set type = 'application/octet-stream' where hash = ?").run(picture.hash)
    expect((await call(env, `/i/${picture.hash}`, { token })).status).toBe(404)
    await upload(picture)
    const after = await call(env, `/i/${picture.hash}.png`, { host: 'nibeditor.com', token })
    expect(after.status).toBe(200)
    expect(after.headers.get('content-type')).toBe('image/png')
    expect((await env.NOTES.get(`blobs/${picture.hash}`))?.httpMetadata?.contentType).toBe('image/png')
    expect(env.db.prepare('select type from blobs where hash = ?').all(picture.hash)).toEqual([{ type: 'image/png' }])
  })
  test('is a miss for something never stored', async () => {
    expect((await call(env, `/i/${OTHER}.png`, { token })).status).toBe(404)
  })
})
describe('what an old site was dressed in', () => {
  test('is no longer served on any host, since no published note embeds it', async () => {
    const created = await call(env, '/v1/spaces', { token, body: { name: 'Field notes' } })
    const space: string = created.json.space.id
    await call(env, `/v1/spaces/${space}/notes`, { token, body: { path: 'Hello.md', content: '# Hello\n' } })
    env.db.prepare("update spaces set blog_enabled = 1, blog_subdomain = 'field' where id = ?").run(space)
    await upload(sized(64), { type: 'text/javascript' })
    await call(env, `/v1/spaces/${space}/files`, {
      method: 'PUT',
      token,
      body: { files: [{ path: 'publish.js', hash: sized(64).hash }] },
    })
    for (const host of ['field.orden.so', 'orden.so']) {
      expect((await call(env, `/i/${sized(64).hash}.js`, { host })).status).toBe(404)
    }
  })
})
describe('giving an image back', () => {
  test('stops it counting', async () => {
    await upload(sized(2048))
    await call(env, `/v1/blobs/${sized(2048).hash}`, { method: 'DELETE', token })
    const usage = await call(env, '/v1/usage', { token })
    expect(usage.json.used).toBe(start)
  })
  test('leaves it served while another account still keeps it', async () => {
    const other = await signIn(env, 'other@b.dev')
    await upload(sized(2048))
    await upload(sized(2048), { token: other })
    await call(env, `/v1/blobs/${sized(2048).hash}`, { method: 'DELETE', token })
    expect((await call(env, `/i/${sized(2048).hash}.png`, { token: other })).status).toBe(200)
  })
  for (const route of ['/v1/blobs', '/v2/blobs']) {
    test(`keeps the bytes for an account storing them on ${route} while the last other holder gives them back`, async () => {
      const other = await signIn(env, 'other@b.dev')
      const picture = sized(2048)
      await upload(picture, { token: other })
      const get = env.NOTES.get.bind(env.NOTES)
      let handedBack = false
      env.NOTES.get = async (...args: Parameters<typeof get>) => {
        const found = await get(...args)
        if (!handedBack && args[0] === `blobs/${picture.hash}`) {
          handedBack = true
          await call(env, `/v1/blobs/${picture.hash}`, { method: 'DELETE', token: other })
        }
        return found
      }
      const stored = await call(env, `${route}/${picture.hash}`, {
        method: 'PUT',
        token,
        raw: picture.bytes,
        headers: { 'content-type': 'image/png' },
      })
      env.NOTES.get = get
      expect(handedBack).toBe(true)
      expect(stored.status).toBe(201)
      expect(await env.NOTES.get(`blobs/${picture.hash}`)).not.toBeNull()
    })
  }
  for (const route of ['/v1/blobs', '/v2/blobs']) {
    test(`keeps the bytes an account puts on ${route} while the last other holder's give-back deletes them`, async () => {
      const other = await signIn(env, 'other@b.dev')
      const picture = sized(2048)
      await upload(picture, { token: other })
      env.db.prepare('delete from blobs where hash = ?').run(picture.hash)
      const put = env.NOTES.put.bind(env.NOTES)
      let deleted = false
      env.NOTES.put = (async (...args: Parameters<typeof put>) => {
        const done = await put(...args)
        if (!deleted && args[0] === `blobs/${picture.hash}`) {
          deleted = true
          await env.NOTES.delete(`blobs/${picture.hash}`)
        }
        return done
      }) as typeof env.NOTES.put
      const stored = await call(env, `${route}/${picture.hash}`, {
        method: 'PUT',
        token,
        raw: picture.bytes,
        headers: { 'content-type': 'image/png' },
      })
      env.NOTES.put = put
      expect(deleted).toBe(true)
      expect(stored.status).toBe(201)
      expect(await env.NOTES.get(`blobs/${picture.hash}`)).not.toBeNull()
    })
  }
  test('hands it to the owner of a space that still uses it, rather than deleting it', async () => {
    const owner = await signIn(env, 'owner@b.dev')
    const theirs = (
      await call<{ space: { id: string } }>(env, '/v1/spaces', {
        token: owner,
        body: { name: 'Theirs' },
      })
    ).json.space.id
    await joined(env, owner, theirs, 'a@b.dev', 'write', { as: token })
    const picture = sized(2048)
    await upload(picture)
    await call(env, `/v1/spaces/${theirs}/notes`, {
      token,
      body: { path: 'N.md', content: `![](https://orden.so/i/${picture.hash}.png)` },
    })
    const pages = (
      await call<{ note: { id: string } }>(env, `/v1/spaces/${theirs}/notes`, {
        token,
        body: { path: 'L.pages', content: '{}' },
      })
    ).json.note.id
    const pdf = new TextEncoder().encode('%PDF-1.4\ngiven back\n%%EOF\n')
    const paper = createHash('sha256').update(pdf).digest('hex')
    await upload({ bytes: pdf, hash: paper }, { type: 'application/pdf' })
    await call(env, `/v1/notes/${pages}/paper`, { method: 'PUT', token, body: { hash: paper } })
    await call(env, `/v1/spaces/${theirs}/share/members/a%40b.dev`, {
      method: 'DELETE',
      token: owner,
    })
    for (const hash of [picture.hash, paper]) {
      expect((await call(env, `/v1/blobs/${hash}`, { method: 'DELETE', token })).status).toBe(200)
    }
    expect(await stored(env, picture.hash)).toBe(200)
    expect((await call(env, `/v1/notes/${pages}/paper`, { token: owner })).status).toBe(200)
    const ownerId = env.db.prepare("select id from users where email = 'owner@b.dev'").get() as {
      id: string
    }
    for (const hash of [picture.hash, paper]) {
      expect(env.db.prepare('select user_id from blobs where hash = ?').all(hash)).toEqual([{ user_id: ownerId.id }])
    }
    expect((await call(env, '/v1/usage', { token })).json.used).toBe(start)
  })
  test('hands it over even while a stranger holds the same bytes as something else', async () => {
    const owner = await signIn(env, 'owner@b.dev')
    const stranger = await signIn(env, 'stranger@b.dev')
    const theirs = (
      await call<{ space: { id: string } }>(env, '/v1/spaces', {
        token: owner,
        body: { name: 'Theirs' },
      })
    ).json.space.id
    await joined(env, owner, theirs, 'a@b.dev', 'write', { as: token })
    const picture = sized(2048)
    await upload(picture)
    await call(env, `/v1/spaces/${theirs}/notes`, {
      token,
      body: { path: 'N.md', content: `![](https://orden.so/i/${picture.hash}.png)` },
    })
    expect((await upload(picture, { token: stranger, type: 'application/pdf' })).status).toBe(201)
    await call(env, `/v1/blobs/${picture.hash}`, { method: 'DELETE', token })
    await call(env, `/v1/blobs/${picture.hash}`, { method: 'DELETE', token: stranger })
    expect(await stored(env, picture.hash)).toBe(200)
  })
  test('hands it over from a note the sweep has not read yet', async () => {
    const owner = await signIn(env, 'owner@b.dev')
    const theirs = (
      await call<{ space: { id: string } }>(env, '/v1/spaces', {
        token: owner,
        body: { name: 'Theirs' },
      })
    ).json.space.id
    await joined(env, owner, theirs, 'a@b.dev', 'write', { as: token })
    const picture = sized(2048)
    await upload(picture)
    const note = (
      await call<{ note: { id: string } }>(env, `/v1/spaces/${theirs}/notes`, {
        token,
        body: { path: 'N.md', content: `![](https://orden.so/i/${picture.hash}.png)` },
      })
    ).json.note.id
    env.db.prepare('delete from note_pictures where note_id = ?').run(note)
    env.db.prepare('update notes set front_rev = 1 where id = ?').run(note)
    await call(env, `/v1/blobs/${picture.hash}`, { method: 'DELETE', token })
    expect(await stored(env, picture.hash)).toBe(200)
    expect((await call(env, '/v1/usage', { token })).json.used).toBe(start)
  })
  test('keeps it rather than guessing while a space it writes in is unread', async () => {
    const owner = await signIn(env, 'owner@b.dev')
    const theirs = (
      await call<{ space: { id: string } }>(env, '/v1/spaces', {
        token: owner,
        body: { name: 'Theirs' },
      })
    ).json.space.id
    await joined(env, owner, theirs, 'a@b.dev', 'write', { as: token })
    for (let at = 0; at < 260; at++) {
      env.db
        .prepare(
          `insert into notes (id, space_id, path, seq, updated_at, size, hash, front_rev)
           values (?, ?, ?, ?, ?, 5, 'h', 1)`,
        )
        .run(`old${String(at)}`, theirs, `old${String(at)}.md`, 1000 + at, 1)
    }
    const ownerBefore = (await call(env, '/v1/usage', { token: owner })).json.used
    const picture = sized(4096)
    await upload(picture)
    const given = await call(env, `/v1/blobs/${picture.hash}`, { method: 'DELETE', token })
    expect(given.status).toBe(409)
    expect((await call(env, '/v1/usage', { token: owner })).json.used).toBe(ownerBefore)
    expect(env.db.prepare('select count(*) as n from blobs where hash = ?').get(picture.hash)).toEqual({ n: 1 })
  })
  test('and deletes it when only its own notes show it', async () => {
    const own = (await call<{ space: { id: string } }>(env, '/v1/spaces', { token, body: { name: 'Mine' } })).json.space
      .id
    const picture = sized(2048)
    await upload(picture)
    await call(env, `/v1/spaces/${own}/notes`, {
      token,
      body: { path: 'N.md', content: `![](https://orden.so/i/${picture.hash}.png)` },
    })
    await call(env, `/v1/blobs/${picture.hash}`, { method: 'DELETE', token })
    expect(env.keys()).not.toContain(`blobs/${picture.hash}`)
  })
})
describe('a name that is not a hash', () => {
  test('cannot be given back either', async () => {
    const response = await call(env, '/v1/blobs/%2e%2e%2fspaces%2fsomebody-else', {
      method: 'DELETE',
      token,
    })
    expect(response.status).toBe(400)
    expect((await call(env, '/v1/blobs/not-a-hash', { method: 'DELETE', token })).status).toBe(400)
  })
})
describe('an upload that is too big', () => {
  test('is turned away on what it says, before its body is read', async () => {
    const response = await call(env, `/v1/blobs/${HASH}`, {
      method: 'PUT',
      token,
      raw: new Uint8Array(8),
      headers: { 'content-type': 'image/png', 'content-length': String(64 * 1024 * 1024) },
    })
    expect(response.status).toBe(413)
  })
})
describe('the quota', () => {
  test('counts notes as well as images', async () => {
    const space = await call(env, '/v1/spaces', { token, body: { name: 'Work' } })
    await call(env, `/v1/spaces/${space.json.space.id}/notes`, {
      token,
      body: { path: 'a.md', content: 'x'.repeat(500) },
    })
    await upload(sized(1500))
    const usage = await call(env, '/v1/usage', { token })
    expect(usage.json.used).toBe(start + 2000)
    expect(usage.json.limit).toBe(QUOTA)
  })
  test('counts a note in Recently deleted, whose bytes are still kept', async () => {
    const space = await call(env, '/v1/spaces', { token, body: { name: 'Work' } })
    const note = await call(env, `/v1/spaces/${space.json.space.id}/notes`, {
      token,
      body: { path: 'a.md', content: 'x'.repeat(5000) },
    })
    expect((await call(env, '/v1/usage', { token })).json.used).toBe(start + 5000)
    await call(env, `/v1/notes/${note.json.note.id}`, { method: 'DELETE', token })
    expect((await call(env, '/v1/usage', { token })).json.used).toBe(start + 5000)
    await call(env, `/v1/trash/notes/${note.json.note.id}`, { method: 'DELETE', token })
    expect((await call(env, '/v1/usage', { token })).json.used).toBe(start)
  })
  test('is counted per account', async () => {
    const other = await signIn(env, 'other@b.dev')
    const before = (await call(env, '/v1/usage', { token: other })).json.used
    await upload(sized(4096))
    const theirs = await call(env, '/v1/usage', { token: other })
    expect(theirs.json.used).toBe(before)
  })
  test('lets one of two uploads through when only one fits, however they land', async () => {
    const owner = (env.db.prepare('select id from users limit 1').get() as { id: string }).id
    const size = 4096
    env.db
      .prepare('insert into blobs (hash, user_id, size, type, created_at) values (?, ?, ?, ?, ?)')
      .run(OTHER, owner, QUOTA - start - size - 1, 'image/png', 1)
    const first = file(size, 1)
    const second = file(size, 2)
    env.justBefore(/insert into blobs/, () => {
      env.db
        .prepare('insert into blobs (hash, user_id, size, type, created_at) values (?, ?, ?, ?, ?)')
        .run(second.hash, owner, size, 'image/png', 1)
    })
    const response = await upload(first)
    expect(response.status).toBe(507)
    expect(env.db.prepare('select hash from blobs where hash = ?').all(first.hash)).toEqual([])
    expect(env.keys()).not.toContain(`blobs/${first.hash}`)
    expect((await call(env, '/v1/usage', { token })).json.used).toBeLessThanOrEqual(QUOTA)
  })
  test('turns away an image that would not fit', async () => {
    const owner = env.db.prepare('select id from users limit 1').get() as { id: string }
    env.db
      .prepare('insert into blobs (hash, user_id, size, type, created_at) values (?, ?, ?, ?, ?)')
      .run(OTHER, owner.id, QUOTA, 'image/png', 1)
    const response = await upload(sized(1))
    expect(response.status).toBe(507)
  })
})
describe('an account with a storage limit of its own', () => {
  const limitTo = (email: string, limit: number | null) =>
    env.db.prepare('update users set storage_limit = ? where email = ?').run(limit, email)
  const fill = (email: string, size: number) =>
    env.db
      .prepare(
        "insert into blobs (hash, user_id, size, type, created_at) select ?, id, ?, 'image/png', 1 from users where email = ?",
      )
      .run(OTHER, size, email)
  const usage = async (as = token) => (await call(env, '/v1/usage', { token: as })).json
  test.each([
    ['above the default', QUOTA + 4096, QUOTA + 4096],
    ['below the default', 100_000, 100_000],
    ['of none, which is the default', null, QUOTA],
  ])('%s, is told it and held to it', async (_, own, limit) => {
    limitTo('a@b.dev', own)
    expect(await usage()).toEqual({ used: start, limit })
    fill('a@b.dev', limit - start - 1000)
    expect((await upload(file(1001, 1))).status).toBe(507)
    expect((await upload(file(1000, 2))).status).toBe(201)
  })
  test('is held to it by the write itself, when another upload lands first', async () => {
    limitTo('a@b.dev', start + 5000)
    env.justBefore(/insert into blobs/, () => fill('a@b.dev', 4000))
    expect((await upload(sized(1001))).status).toBe(507)
    expect(env.keys()).not.toContain(`blobs/${sized(1001).hash}`)
  })
  test('leaves every other account at the default', async () => {
    const other = await signIn(env, 'other@b.dev')
    limitTo('a@b.dev', 1)
    expect((await usage(other)).limit).toBe(QUOTA)
    expect((await upload(sized(1000), { token: other })).status).toBe(201)
  })
  test('holds the notes others write in its spaces to it, and the files they send to theirs', async () => {
    const space = (await call(env, '/v1/spaces', { token, body: { name: 'Shared' } })).json.space.id
    const writer = await signIn(env, 'writer@b.dev')
    await joined(env, token, space, 'writer@b.dev', 'write', { as: writer })
    const note = (path: string) =>
      call(env, `/v1/spaces/${space}/notes`, { token: writer, body: { path, content: 'x'.repeat(1000) } })
    const send = (contents: { bytes: Uint8Array; hash: string }) =>
      call(env, `/v2/blobs/${contents.hash}?space=${space}`, { method: 'PUT', token: writer, raw: contents.bytes })
    const { used } = await usage()
    limitTo('a@b.dev', used + 1000)
    limitTo('writer@b.dev', 0)
    expect((await note('one.md')).status).toBe(201)
    expect((await send(sized(1000))).status).toBe(507)
    expect(await usage()).toEqual({ used: used + 1000, limit: used + 1000 })
    limitTo('writer@b.dev', QUOTA * 2)
    expect((await note('two.md')).status).toBe(507)
    expect((await send(sized(1000))).status).toBe(201)
  })
})
describe('a writer who deletes their account', () => {
  test('leaves the paper they gave the owner’s notebook, handed to the owner', async () => {
    const owner = await signIn(env, 'owner@b.dev')
    const theirs = (
      await call<{ space: { id: string } }>(env, '/v1/spaces', {
        token: owner,
        body: { name: 'Theirs' },
      })
    ).json.space.id
    await joined(env, owner, theirs, 'a@b.dev', 'write', { as: token })
    const lecture = (
      await call<{ note: { id: string } }>(env, `/v1/spaces/${theirs}/notes`, {
        token: owner,
        body: { path: 'Lecture.pages', content: '{}' },
      })
    ).json.note.id
    const pdf = new TextEncoder().encode('%PDF-1.4\nthe lecture\n%%EOF\n')
    const paper = createHash('sha256').update(pdf).digest('hex')
    expect((await upload({ bytes: pdf, hash: paper }, { type: 'application/pdf' })).status).toBe(201)
    await call(env, `/v1/notes/${lecture}/paper`, { method: 'PUT', token, body: { hash: paper } })
    expect((await call(env, `/v1/notes/${lecture}/paper`, { token: owner })).status).toBe(200)
    const writer = env.db.prepare("select id, email from users where email = 'a@b.dev'").get() as {
      id: string
      email: string
    }
    const { eraseAccount } = await import('../src/sync-server-engine/src/erase')
    const { sweepLeftovers } = await import('../src/sync-server-engine/src/leftovers')
    await eraseAccount(env, { id: writer.id, email: writer.email, name: null, created_at: 1 })
    await sweepLeftovers(env)
    expect((await call(env, `/v1/notes/${lecture}/paper`, { token: owner })).status).toBe(200)
    const ownerId = env.db.prepare("select id from users where email = 'owner@b.dev'").get() as {
      id: string
    }
    expect(env.db.prepare('select user_id from blobs where hash = ?').all(paper)).toEqual([{ user_id: ownerId.id }])
  })
})

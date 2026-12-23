import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { indexed } from '@orden/scan/indexed'
import { parseQuery } from '@orden/scan/search/query'
import { indexAnswerOf, searchAnswerOf, type SearchRequest } from '@orden/scan/wire'
import { call, signIn, type TestEnv, testEnv, pastGuest } from './harness'
import { invited, live } from './sync2'

let env: TestEnv
let token: string
let space: string
beforeEach(async () => {
  env = testEnv()
  live(env)
  token = await signIn(env, 'reading@example.com')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Reading' } })).json.space.id
})
afterEach(() => env.close())
async function made(path: string, content: string): Promise<string> {
  const answer = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
  if (answer.status !== 201) throw new Error(`${path}: ${answer.text}`)
  await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
  return answer.json.note.id
}
async function index(ids: unknown, as = token) {
  return await call(env, `/v2/spaces/${space}/index`, { token: as, body: { ids } })
}
async function search(request: Omit<SearchRequest, 'query' | 'terms'> & { q: string }, as = token) {
  const { q, ...rest } = request
  return await call(env, `/v2/spaces/${space}/search`, {
    token: as,
    body: { query: parseQuery(q), terms: [], ...rest },
  })
}
const NOTE = `---
status: draft
---
# Plans

See [[Ideas]] and #work.

- [ ] Write the plan
`
describe('the index', () => {
  test("answers a note's scan as the browser makes it, with the rows it carries", async () => {
    const id = await made('Projects/Plans.md', NOTE)
    const answer = await index([id])
    expect(answer.status).toBe(200)
    const items = indexAnswerOf(answer.json)
    const row = env.db.prepare('select * from notes where id = ?').get(id) as {
      doc_seq: number | null
      seq: number
      updated_at: number
    }
    const stamp = { size: NOTE.length, mtime: row.updated_at, ctime: row.updated_at }
    expect(items).toEqual([{ id, docSeq: row.doc_seq ?? row.seq, scan: indexed('Projects/Plans.md', NOTE, stamp) }])
    const scan = items?.[0] && 'scan' in items[0] ? items[0].scan : null
    expect(scan?.links.map((one) => one.target)).toEqual(['Ideas'])
    expect(scan?.tags).toEqual(['work'])
    expect(scan?.front).toBe('status: draft')
    expect(scan?.tasks?.map((one) => one.text)).toEqual(['Write the plan'])
  })
  test("a plane's marks and a website's", async () => {
    const plane = await made(
      'Board.canvas',
      JSON.stringify({
        nodes: [{ id: 'a', type: 'file', file: 'Plans.md', x: 0, y: 0, width: 1, height: 1 }],
        edges: [],
      }),
    )
    const site = await made('Svelte.url', '[InternetShortcut]\r\nURL=https://svelte.dev/\r\n')
    const items = indexAnswerOf((await index([plane, site])).json) ?? []
    const scans = new Map(items.map((one) => [one.id, 'scan' in one ? one.scan : null]))
    expect(scans.get(plane)?.links.map((one) => one.target)).toEqual(['/Plans.md'])
    expect(scans.get(site)?.address).toBe('https://svelte.dev/')
  })
  test('a note gone, or never in this space, is gone', async () => {
    const id = await made('Gone.md', '# Gone\n')
    await call(env, `/v1/notes/${id}`, { token, method: 'DELETE' })
    const answer = indexAnswerOf((await index([id, 'nothing-here'])).json)
    expect(answer).toEqual(
      expect.arrayContaining([
        { id, refused: 'gone' },
        { id: 'nothing-here', refused: 'gone' },
      ]),
    )
  })
  test("words that are not the row's are never read as it: the row's are, or it is left out, to be asked again", async () => {
    const id = await made('Halfway.md', '# Before\n')
    await env.NOTES.put(`spaces/${space}/${id}`, '# After\n')
    const [read] = indexAnswerOf((await index([id])).json) ?? []
    expect(read).toMatchObject({ id, scan: { headings: ['Before'] } })
    env.db.prepare("update notes set hash = 'nowhere' where id = ?").run(id)
    expect(indexAnswerOf((await index([id])).json)).toEqual([])
  })
  test('refuses what is not a request, and more than a batch', async () => {
    expect((await index('one')).status).toBe(400)
    expect((await index(Array.from({ length: 201 }, (_, at) => `n${String(at)}`))).status).toBe(400)
  })
  test("is a reader's too, and nobody else's", async () => {
    const id = await made('Shared.md', '# Shared\n')
    const reader = await invited(env, token, space, 'reader@example.com', 'read')
    expect(indexAnswerOf((await index([id], reader)).json)).toHaveLength(1)
    const stranger = await signIn(env, 'stranger@example.com')
    expect((await index([id], stranger)).status).toBeGreaterThanOrEqual(400)
  })
})
describe('the search', () => {
  test('answers hits by id, with the line, as the browser walks', async () => {
    const plans = await made('Plans.md', '# Plans\n\nthe garden in spring\n')
    await made('Other.md', '# Other\n\nnothing here\n')
    const answer = searchAnswerOf((await search({ q: 'garden', limit: 10 })).json)
    expect(answer?.after).toBeNull()
    expect(answer?.ended).toBe('whole')
    expect(searchAnswerOf((await search({ q: '/(a+)+b/', limit: 10 })).json)?.ended).toBe('slow')
    expect(answer?.hits).toEqual([
      expect.objectContaining({
        id: plans,
        path: 'Plans.md',
        line: 2,
        text: 'the garden in spring',
      }),
    ])
  })
  test('leaves out what the browser reads itself, what the space leaves out, and its own', async () => {
    const mine = await made('Mine.md', 'garden\n')
    await made('Drafts/Old.md', 'garden\n')
    await made('.orden/Own.md', 'garden\n')
    const kept = await made('Kept.md', 'garden\n')
    const answer = searchAnswerOf((await search({ q: 'garden', limit: 10, skip: [mine], excluded: ['Drafts'] })).json)
    expect(answer?.hits.map((one) => one.id)).toEqual([kept])
  })
  test('a page at a time, and on from where the last one ended', async () => {
    const ids: string[] = []
    for (let at = 0; at < 205; at += 1) ids.push(await made(`n${String(at)}.md`, `word ${String(at)}\n`))
    const first = searchAnswerOf((await search({ q: 'word', limit: 200 })).json)
    expect(first?.hits).toHaveLength(200)
    expect(first?.after).not.toBeNull()
    const rest = searchAnswerOf((await search({ q: 'word', limit: 200, after: first?.after ?? '' })).json)
    expect(rest?.after).toBeNull()
    expect(new Set([...(first?.hits ?? []), ...(rest?.hits ?? [])].map((one) => one.id))).toEqual(new Set(ids))
  })
  test('the server decides the size of a page, and no line is lost between two', async () => {
    await made('Long.md', '- word\n'.repeat(150_000))
    for (const name of ['a', 'b', 'c']) await made(`${name}.md`, '- word\n'.repeat(2000))
    const lines: string[] = []
    let after: string | null | undefined
    while (after !== null) {
      const next = after === undefined ? {} : { after }
      const page = searchAnswerOf((await search({ q: 'word -other', limit: 1_000_000, ...next })).json)
      expect(page?.hits.length).toBeLessThanOrEqual(5000)
      for (const hit of page?.hits ?? []) if (hit.path !== 'Long.md') lines.push(`${hit.path} ${String(hit.line)}`)
      after = page?.after ?? null
    }
    expect(new Set(lines).size).toBe(6000)
    expect(lines).toHaveLength(6000)
  })
  test('loose guesses come back with their scores', async () => {
    await made('Garden.md', 'the gardens are green\n')
    const answer = await call(env, `/v2/spaces/${space}/search`, {
      token,
      body: { query: parseQuery('gardn'), terms: ['gardn'], limit: 10 },
    })
    const read = searchAnswerOf(answer.json)
    expect(read?.hits).toEqual([])
    expect(read?.loose[0]?.score).toBeGreaterThan(0)
  })
  test('refuses a query that is not one', async () => {
    const answer = await call(env, `/v2/spaces/${space}/search`, {
      token,
      body: { query: { kind: 'nonsense' }, terms: [], limit: 10 },
    })
    expect(answer.status).toBe(400)
  })
})
describe('who may ask', () => {
  const SECRET = 'the code is quokka'
  async function linkGuest(item: string): Promise<{ token: string; id: string }> {
    const at = `/v1/spaces/${space}/share/link?item=${item}`
    const { json } = await call(env, at, {
      method: 'PUT',
      token,
      body: { role: 'read', mode: 'open' },
    })
    const found = /\/join\/([a-f0-9]+)/.exec((json as { link?: { url?: string } }).link?.url ?? '')
    if (!found?.[1]) throw new Error('no link was made')
    const joined = await call(env, `/v1/join/${found[1]}`, { method: 'POST', body: {} })
    return { token: joined.json.token, id: joined.json.guest.id }
  }
  async function reaches(as: string, id: string): Promise<{ index: number; search: number }> {
    const asked = await index([id], as)
    const found = await search({ q: 'quokka', limit: 10 }, as)
    if (asked.status !== 200) expect(asked.text).not.toContain('quokka')
    if (found.status !== 200) expect(found.text).not.toContain('quokka')
    return { index: asked.status, search: found.status }
  }
  test('a member of the space reads both, at the read role, and a guest of it neither', async () => {
    const id = await made('Plans.md', `# Plans\n\n${SECRET}\n`)
    const reader = await invited(env, token, space, 'reader@example.com', 'read')
    expect(indexAnswerOf((await index([id], reader)).json)?.[0]).toMatchObject({ id })
    expect(searchAnswerOf((await search({ q: 'quokka', limit: 10 }, reader)).json)?.hits).toEqual([
      expect.objectContaining({ id, text: SECRET }),
    ])
    const guest = await pastGuest(env, space, 'read')
    expect(await reaches(guest.token, id)).toEqual({ index: 404, search: 404 })
  })
  test("somebody handed one note reaches neither, not even that note's", async () => {
    const shared = await made('Shared.md', `# Shared\n\n${SECRET}\n`)
    await made('Private.md', `# Private\n\n${SECRET}\n`)
    const member = await invited(env, token, space, 'one@example.com', 'read', shared)
    const guest = await linkGuest(shared)
    for (const as of [member, guest.token]) {
      expect(await reaches(as, shared)).toEqual({ index: 404, search: 404 })
    }
  })
  test('a member let go of reaches nothing from then on', async () => {
    const id = await made('Plans.md', `# Plans\n\n${SECRET}\n`)
    const member = await invited(env, token, space, 'gone@example.com', 'read')
    expect(await reaches(member, id)).toEqual({ index: 200, search: 200 })
    await call(env, `/v1/spaces/${space}/share/members/gone@example.com`, {
      method: 'DELETE',
      token,
    })
    expect(await reaches(member, id)).toEqual({ index: 404, search: 404 })
  })
  test("another person's space is nobody else's, and none of it answers through this one", async () => {
    const id = await made('Plans.md', `# Plans\n\n${SECRET}\n`)
    const stranger = await signIn(env, 'stranger@example.com')
    expect(await reaches(stranger, id)).toEqual({ index: 404, search: 404 })
    const theirs = (await call(env, '/v1/spaces', { token: stranger, body: { name: 'Theirs' } })).json.space.id
    const asked = await call(env, `/v2/spaces/${theirs}/index`, {
      token: stranger,
      body: { ids: [id] },
    })
    expect(indexAnswerOf(asked.json)).toEqual([{ id, refused: 'gone' }])
    const found = await call(env, `/v2/spaces/${theirs}/search`, {
      token: stranger,
      body: { query: parseQuery('quokka'), terms: [], limit: 10 },
    })
    expect(searchAnswerOf(found.json)?.hits).toEqual([])
    expect(asked.text + found.text).not.toContain('quokka')
  })
})

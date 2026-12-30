import { createHash } from 'node:crypto'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import type { OpsResponse } from '@orden/sync-core'
import { beforeEach, describe, expect, test } from 'vitest'
import { previewPublished, servePublished } from '../src/sync-server-blog/src/api'
import { PAGE_CSS_PATH } from '../src/sync-server-blog/src/style'
import { fillPublished } from '../src/sync-server-engine/src/api'
import { call, file, joined, signIn, testEnv, type TestEnv } from './harness'
import { live } from './sync2'

let env: TestEnv
let token: string
let space: string
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
  env.db.prepare("update users set name = 'Ada Lovelace' where email = 'a@b.dev'").run()
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Field notes' } })).json.space.id
})
async function addNote(path: string, content: string): Promise<string> {
  const made = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
  expect(made.status, made.text).toBeLessThan(300)
  return made.json.note.id
}
function publish(note: string, slug: string, options: Record<string, boolean> = {}) {
  env.db
    .prepare(
      'insert into published_notes (note_id, space_id, slug, options, published_at, updated_at) values (?, ?, ?, ?, 1, 1)',
    )
    .run(note, space, slug, JSON.stringify(options))
}
async function open(path: string) {
  const answer = await servePublished(env, new URL(`https://orden.so${path}`))
  return { status: answer.status, headers: answer.headers, text: await answer.text() }
}
describe('a published note', () => {
  test('is the note as it is now, under its title, with the owner’s name', async () => {
    const note = await addNote('Trip.md', '# Trip to Lisbon\n\nFirst **day**.\n')
    publish(note, 'trip-to-lisbon-k3f9q2')
    const page = await open('/p/trip-to-lisbon-k3f9q2')
    expect(page.status).toBe(200)
    expect(page.text).toContain('<strong>day</strong>')
    expect(page.text).toMatch(/<h1[^>]*>Trip to Lisbon<\/h1><p class="by">by Ada Lovelace<\/p>/)
    expect(page.text).toContain(`href="/p/_${PAGE_CSS_PATH}"`)
    const content = '# Trip to Lisbon\n\nSecond day.\n'
    expect((await call(env, `/v1/notes/${note}`, { method: 'PUT', token, body: { content } })).status).toBe(200)
    expect((await open('/p/trip-to-lisbon-k3f9q2')).text).toContain('Second day.')
  })
  test('without the name when the owner hides it', async () => {
    publish(await addNote('Trip.md', '# Trip\n'), 'trip-a1', { byline: false })
    const page = await open('/p/trip-a1')
    expect(page.text).not.toContain('Ada Lovelace')
  })
  test('names the people it mentions and says nobody’s id, in code and in the title too', async () => {
    const mira = '[@Mira](orden://person/ab-12)'
    const code = ['', 'js', 'css', 'rust'].map((one) => `\`\`\`${one}\n${mira}\n\`\`\`\n`).join('\n')
    const words = `---\ndescription: By ${mira}\n---\n\n# With ${mira}\n\nAsk ${mira}, \`${mira}\`\n\n${code}`
    publish(await addNote('Inner.md', words), 'inner-a1')
    publish(await addNote('Ask.md', `${words}\n![[Inner]]\n`), 'ask-a1')
    const page = await open('/p/ask-a1')
    expect(page.text.split('<p>Ask @Mira, <code>@Mira</code></p>')).toHaveLength(3)
    expect(page.text).not.toContain('ab-12')
  })
  test('takes its name as its title when it has no heading', async () => {
    publish(await addNote('Plans/Garden.md', 'Dig.\n'), 'garden-a1')
    expect((await open('/p/garden-a1')).text).toContain('<h1>Garden</h1>')
  })
  test('keeps search engines away unless the owner lets them in', async () => {
    publish(await addNote('One.md', '# One\n'), 'one-a1')
    publish(await addNote('Two.md', '# Two\n'), 'two-a1', { indexed: true })
    const hidden = await open('/p/one-a1')
    expect(hidden.text).toContain('<meta name="robots" content="noindex">')
    expect(hidden.headers.get('x-robots-tag')).toBe('noindex')
    const found = await open('/p/two-a1')
    expect(found.text).not.toContain('noindex')
    expect(found.headers.get('x-robots-tag')).toBeNull()
  })
  test('links to the other published notes of its space, and names the rest as plain text', async () => {
    publish(await addNote('Other.md', '# Other\n'), 'other-a1')
    await addNote('Secret.md', '# Secret\n')
    publish(
      await addNote(
        'Hub.md',
        '# Hub\n\nSee [[Other]], [[Secret]] and [the secret](Secret.md) and [web](https://example.com).\n',
      ),
      'hub-a1',
    )
    const page = await open('/p/hub-a1')
    expect(page.text).toContain('href="/p/other-a1"')
    expect(page.text).toContain('Secret')
    expect(page.text).not.toMatch(/<a[^>]*>Secret<\/a>/)
    expect(page.text).not.toMatch(/<a[^>]*>the secret<\/a>/)
    expect(page.text).toContain('href="https://example.com"')
  })
  test('embeds the published note a link by the same name opens, in whatever folder it is', async () => {
    publish(await addNote('Travel/Lisbon/Packing.md', 'The deeper list.\n'), 'deep-a1')
    publish(await addNote('Travel/Packing.md', 'Bring a hat.\n'), 'packing-a1')
    await addNote('Private/Diary.md', 'Nobody reads this.\n')
    publish(await addNote('Trip.md', '[[Packing]]\n\n![[Packing]]\n\n![[Diary]]\n'), 'trip-a1')
    const page = await open('/p/trip-a1')
    expect(page.text).toContain('href="/p/packing-a1"')
    expect(page.text).toContain('Bring a hat.')
    expect(page.text).not.toContain('The deeper list.')
    expect(page.text).not.toContain('Nobody reads this.')
  })
  test('is gone while the note is deleted, and back when it is restored', async () => {
    const note = await addNote('Trip.md', '# Trip\n')
    publish(note, 'trip-a1')
    env.db.prepare('update notes set deleted = 1, deleted_at = 1 where id = ?').run(note)
    const gone = await open('/p/trip-a1')
    expect(gone.status).toBe(404)
    expect(gone.text).toContain('Not found')
    env.db.prepare('update notes set deleted = 0, deleted_at = null where id = ?').run(note)
    expect((await open('/p/trip-a1')).status).toBe(200)
  })
  test('a slug nobody published, or one with more after it, is not found', async () => {
    publish(await addNote('Trip.md', '# Trip\n'), 'trip-a1')
    expect((await open('/p/nothing-here')).status).toBe(404)
    expect((await open('/p/trip-a1/more')).status).toBe(404)
    expect((await open('/p/')).status).toBe(404)
  })
  test('of a kind that is not published is not found', async () => {
    publish(await addNote('Site.url', '[InternetShortcut]\nURL=https://example.com\n'), 'site-a1')
    expect((await open('/p/site-a1')).status).toBe(404)
  })
  test('carries what it is styled with under /p/_', async () => {
    const sheet = await open(`/p/_${PAGE_CSS_PATH}`)
    expect(sheet.status).toBe(200)
    expect(sheet.headers.get('content-type')).toContain('text/css')
    expect((await open('/p/_/s/nothing.css')).status).toBe(404)
  })
})
describe('the copy button of a code block', () => {
  const CODE = '# Setup\n\n```sh\nls -la\n```\n'
  const scripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, words = '']) => words)
  test('comes from the one script the page allows', async () => {
    publish(await addNote('Setup.md', CODE), 'setup-a1')
    const page = await open('/p/setup-a1')
    const [script = '', ...more] = scripts(page.text)
    const allowed =
      /; script-src 'sha256-([^' ]+)'; /.exec(page.headers.get('content-security-policy') ?? '')?.[1] ?? ''
    const hash = Array.from(atob(allowed), (one) => one.charCodeAt(0).toString(16).padStart(2, '0')).join('')
    expect(script).toContain('Copy code')
    expect(more).toEqual([])
    expect(hash).toBe(createHash('sha256').update(script).digest('hex'))
  })
  test('also where the code has no language, is indented or comes from an embedded note', async () => {
    publish(await addNote('Inner.md', CODE), 'inner-a1')
    for (const [name, content] of Object.entries({
      plain: '```\nls\n```\n',
      indented: 'Run\n\n    ls\n',
      titled: '```sh title="x.sh"\nls\n```\n',
      embeds: '![[Inner]]\n',
    })) {
      publish(await addNote(`${name}.md`, content), `${name}-a1`)
      expect(scripts((await open(`/p/${name}-a1`)).text), name).toHaveLength(1)
    }
  })
  test('is not on a page without code, on a canvas or in the preview, which run no script', async () => {
    const canvas = writeCanvas({
      ...emptyCanvas(),
      nodes: [{ id: 'a', type: 'text', text: CODE, x: 0, y: 0, width: 240, height: 80 }],
    })
    publish(await addNote('Words.md', 'Words and `code`, and <pre><code>written</code></pre>.\n'), 'words-a1')
    publish(await addNote('Board.canvas', canvas), 'board-a1')
    for (const slug of ['words-a1', 'board-a1', 'nothing-a1']) {
      const page = await open(`/p/${slug}`)
      expect(page.text, slug).not.toContain('<script')
      expect(page.headers.get('content-security-policy'), slug).toContain("script-src 'none'")
    }
    const preview = await previewPublished(env, space, await addNote('Setup.md', CODE), {}, 'light', 'https://orden.so')
    expect(preview.headers.get('content-security-policy')).toContain("script-src 'none'")
    expect(await preview.text()).not.toContain('<script')
  })
})
describe('the head of a published page', () => {
  test('says the title, the description, where the page lives and the card a link shows', async () => {
    publish(
      await addNote(
        'Plan.md',
        '---\ndescription: What we decided.\ndate: 2026-03-04\nimage: /i/abc123.png\n---\n\n# The plan\n\nWe shipped it.\n',
      ),
      'plan-a1',
    )
    const said = (await call(env, '/p/plan-a1')).text
    expect(said).toContain('<title>The plan</title>')
    expect(said).toContain('<meta name="description" content="What we decided.">')
    expect(said).toContain('<link rel="canonical" href="https://orden.so/p/plan-a1">')
    expect(said).toContain('<meta property="og:title" content="The plan">')
    expect(said).toContain('<meta property="article:published_time" content="2026-03-04">')
    expect(said).toContain('<meta property="og:image" content="https://orden.so/i/abc123.png">')
    expect(said).toContain('<meta name="author" content="Ada Lovelace">')
  })
  test('draws no front matter among the words, an icon and a cover an older note still writes there included', async () => {
    publish(
      await addNote(
        'Old.md',
        '---\nicon: rocket\nicon-color: crimson\ncover: sea.png\nstation: Nord\n---\n\n# Old\n\nUp the hill.\n',
      ),
      'old-a1',
    )
    const said = (await call(env, '/p/old-a1')).text
    const body = said.slice(said.indexOf('<body'))
    expect(body).toContain('Up the hill.')
    for (const one of ['icon: rocket', 'icon-color', 'crimson', 'station', 'Nord']) expect(body).not.toContain(one)
  })
  test('takes the first picture for the card where the note names none, and no name when it is hidden', async () => {
    publish(await addNote('Pictured.md', '# Pictured\n\n![a shot](/i/def456.png)\n'), 'pictured-a1', { byline: false })
    const said = (await call(env, '/p/pictured-a1')).text
    expect(said).toContain('<meta property="og:image" content="https://orden.so/i/def456.png">')
    expect(said).not.toContain('name="author"')
  })
})
describe('what a published note embeds', () => {
  test('its pictures and files come with it, and a file stops being served when the page goes', async () => {
    const picture = file(64, 1)
    const paper = file(64, 2)
    for (const [one, type] of [
      [picture, 'image/png'],
      [paper, 'application/pdf'],
    ] as const) {
      const put = await call(env, `/v1/blobs/${one.hash}?space=${space}`, {
        method: 'PUT',
        token,
        raw: one.bytes,
        headers: { 'content-type': type },
      })
      expect(put.status, put.text).toBe(201)
    }
    const files = [{ path: 'Papers/paper.pdf', hash: paper.hash }]
    env.db.prepare('update spaces set files = ? where id = ?').run(JSON.stringify(files), space)
    const note = await addNote('Trip.md', `# Trip\n\n![shot](/i/${picture.hash}.png)\n\n![[paper.pdf]]\n`)
    expect((await call(env, `/i/${paper.hash}.pdf`)).status).toBe(404)
    expect((await call(env, `/i/${picture.hash}.png`)).status).toBe(404)
    publish(note, 'trip-a1')
    const page = await open('/p/trip-a1')
    expect(page.text).toContain(`src="/i/${picture.hash}.png"`)
    expect(page.text).toContain(`href="/i/${paper.hash}.pdf"`)
    expect((await call(env, `/i/${paper.hash}.pdf`)).status).toBe(200)
    expect((await call(env, `/i/${picture.hash}.png`)).status).toBe(200)
    env.db.prepare('delete from published_notes where note_id = ?').run(note)
    expect((await call(env, `/i/${paper.hash}.pdf`)).status).toBe(404)
    expect((await call(env, `/i/${picture.hash}.png`)).status).toBe(404)
    expect((await call(env, `/i/${picture.hash}.png`, { token })).status).toBe(200)
  })
})
test.each([
  ['Trips/Trip.md', '[the paper](../Papers/The%20paper.pdf#page=2)\n'],
  ['Trips/Trip.md', '![the paper](../Papers/The%20paper.pdf)\n'],
  ['Trips/Trip.md', '![the paper](The%20paper.pdf)\n'],
  ['Trip.md', '> [!note]\n> - see [[The paper.pdf|it]]\n'],
  ['Trip.md', '| a |\n| --- |\n| [[Papers/The paper.pdf]] |\n'],
  [
    'Board.canvas',
    writeCanvas({
      ...emptyCanvas(),
      nodes: [{ id: 'a', type: 'file', file: 'Papers/The paper.pdf', x: 0, y: 0, width: 240, height: 80 }],
    }),
  ],
])('a published note leads to the PDF it names, and the PDF is served: %s %s', async (path, content) => {
  const paper = file(64, 5)
  const headers = { 'content-type': 'application/pdf' }
  await call(env, `/v1/blobs/${paper.hash}?space=${space}`, { method: 'PUT', token, raw: paper.bytes, headers })
  const body = { files: [{ path: 'Papers/The paper.pdf', hash: paper.hash }] }
  await call(env, `/v1/spaces/${space}/files`, { method: 'PUT', token, body })
  const note = await addNote(path, content)
  env.db.prepare('delete from note_pictures').run()
  env.db.prepare('delete from vouched_pictures').run()
  env.db.prepare('update notes set front_rev = 4 where id = ?').run(note)
  publish(note, 'trip-a1')
  expect(await fillPublished(env)).toBe(1)
  expect((await open('/p/trip-a1')).text).toMatch(new RegExp(`(href|src)="/i/${paper.hash}\\.pdf`))
  expect((await call(env, `/i/${paper.hash}.pdf`)).status).toBe(200)
  expect(await fillPublished(env)).toBe(0)
})
test('a published note whose reading broke off is read again whole', async () => {
  const note = await addNote('Trip.md', '---\ntitle: New\n---\n')
  env.db.prepare(`update notes set front = '{"title":"Old"}', front_rev = 4 where id = ?`).run(note)
  publish(note, 'trip-a1')
  env.justBefore(/update notes\s+set front = /, () => {
    throw new Error('the database is away')
  })
  await expect(fillPublished(env)).rejects.toThrow()
  expect(await fillPublished(env)).toBe(1)
  const { front } = env.db.prepare('select front from notes where id = ?').get(note) as { front: string }
  expect(front).toContain('New')
})
test.each(['[[!pay.pdf]]', '![[!pay.pdf]]', '[it](!pay.pdf)', '![it](!pay.pdf)'])(
  'a published note leads to the file of the very name it says: %s',
  async (content) => {
    const [said, other] = [file(64, 5), file(65, 6)]
    const headers = { 'content-type': 'application/pdf' }
    for (const { hash, bytes } of [said, other]) {
      await call(env, `/v1/blobs/${hash}?space=${space}`, { method: 'PUT', token, raw: bytes, headers })
    }
    const files = [
      { path: 'Trips/!pay.pdf', hash: said.hash },
      { path: 'Papers/pay.pdf', hash: other.hash },
    ]
    await call(env, `/v1/spaces/${space}/files`, { method: 'PUT', token, body: { files } })
    publish(await addNote('Trips/Trip.md', content), 'trip-a1')
    expect((await open('/p/trip-a1')).text).toContain(`/i/${said.hash}.pdf`)
    expect((await call(env, `/i/${said.hash}.pdf`)).status).toBe(200)
    expect((await call(env, `/i/${other.hash}.pdf`)).status).toBe(404)
  },
)
test('a published note shows the picture kept beside it in a folder, and none that a guest of the note names', async () => {
  live(env)
  await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
  const kept = async (bytes: Uint8Array, type: string, folder: string) => {
    const hash = createHash('sha256').update(bytes).digest('hex')
    const headers = { 'content-type': type }
    await call(env, `/v1/blobs/${hash}?space=${space}`, { method: 'PUT', token, raw: bytes, headers })
    const name = `${hash.slice(0, 16)}.${type === 'image/png' ? 'png' : 'svg'}`
    const ops = [
      { op: `1-${folder}`, t: 'mkdir', id: folder, parent: null, name: folder, seen: 0 },
      { op: `2-${folder}`, t: 'create', id: name, kind: 'file', parent: folder, name, hash, seen: 0 },
    ]
    const made = await call<OpsResponse>(env, `/v2/spaces/${space}/ops`, { token, body: { ops } })
    expect(made.json.results, made.text).toMatchObject([{ ok: true }, { ok: true }])
    return { hash, name }
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Plan</text></svg>'
  const beside = await kept(file(64, 1).bytes, 'image/png', 'assets')
  const other = await kept(file(64, 2).bytes, 'image/png', 'other')
  const drawn = await kept(new TextEncoder().encode(svg), 'image/svg+xml', 'drawn')
  const plan = await addNote('Plan.md', `![[${other.name}]]\n\n![[${drawn.name}]]\n`)
  publish(plan, 'plan-a1')
  expect((await open('/p/plan-a1')).text).toContain(drawn.hash)
  await call(env, `/v1/notes/${plan}`, { method: 'DELETE', token })
  const words = `![](assets/${beside.name})\n\n![[${beside.name}]]\n`
  const note = await addNote('Trip.md', words)
  publish(note, 'trip-a1')
  const guest = await joined(env, token, space, 'friend@example.com', 'write', { item: note })
  const body = { content: `${words}\n![[${other.name}]]\n\n![[${drawn.name}]]\n`, baseVersion: 1 }
  const put = await call(env, `/v1/notes/${note}`, { method: 'PUT', token: guest, body })
  expect(put.status, put.text).toBe(200)
  const page = await open('/p/trip-a1')
  expect(page.text.match(new RegExp(`src="/i/${beside.hash}.png"`, 'g'))).toHaveLength(2)
  expect((await call(env, `/i/${beside.hash}.png`)).status).toBe(200)
  expect(page.text).not.toContain(other.hash)
  expect(page.text).not.toContain(drawn.hash)
  expect((await call(env, `/i/${other.hash}.png`)).status).toBe(404)
  expect((await call(env, `/i/${drawn.hash}.svg`)).status).toBe(404)
})
describe('a published canvas and notebook', () => {
  test('a canvas is its drawing, read only', async () => {
    const canvas = writeCanvas({
      ...emptyCanvas(),
      nodes: [
        { id: 'a', type: 'text', text: 'Hello **board**', x: 0, y: 0, width: 240, height: 80 },
        { id: 'b', type: 'shape', shape: 'ellipse', x: 400, y: 0, width: 120, height: 80, color: '1' },
      ],
      edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }],
    })
    publish(await addNote('Board.canvas', canvas), 'board-a1')
    const page = await open('/p/board-a1')
    expect(page.status).toBe(200)
    expect(page.text).toContain('<h1>Board</h1>')
    expect(page.text).toContain('<svg class="plane"')
    expect(page.text).toContain('<strong>board</strong>')
    expect(page.text).toContain('<ellipse')
    expect(page.text).toContain('var(--canvas-1)')
    expect(page.text).toContain('class="wide"')
    expect(page.text).not.toContain('<script')
  })
  test('a text as wide as its words has the room to stay on its line, at its own size', async () => {
    const text = { id: 'a', type: 'text', text: 'Buy milk', x: 100, y: 0, width: 64, height: 35 } as const
    const nodes = [{ ...text, bare: true as const, hug: 640, align: 'right' as const, size: 13 }]
    publish(await addNote('Words.canvas', writeCanvas({ ...emptyCanvas(), nodes })), 'words-a1')
    const page = await open('/p/words-a1')
    expect(page.text).toContain('<foreignObject x="-476" y="0" width="640" height="35">')
    expect(page.text).toContain('class="card bare" style="font-size:13px;text-align:right;')
  })
  test('the page reaches as low as the words of a text whose box is lower than they are', async () => {
    const text = { id: 'a', type: 'text', text: 'One\n\nTwo\n\nThree', x: 0, y: 0, width: 240, height: 40 } as const
    publish(
      await addNote('Low.canvas', writeCanvas({ ...emptyCanvas(), nodes: [{ ...text, bare: true as const }] })),
      'low-a1',
    )
    expect((await open('/p/low-a1')).text).toContain('viewBox="-32 -32 304 198"')
  })
  test('a canvas with a kept view opens on it, at the size it was seen', async () => {
    const canvas = writeCanvas({
      ...emptyCanvas(),
      nodes: [{ id: 'a', type: 'text', text: 'Far', x: 2000, y: 2000, width: 200, height: 80 }],
    })
    const board = await addNote('Far.canvas', canvas)
    env.db
      .prepare(
        `insert into published_notes (note_id, space_id, slug, options, published_at, updated_at)
         values (?, ?, 'far-a1', ?, 1, 1)`,
      )
      .run(board, space, JSON.stringify({ camera: { x: 100, y: 50, scale: 0.5, width: 1000, height: 600 } }))
    const page = await open('/p/far-a1')
    expect(page.text).toContain('viewBox="-900 -550 2000 1200" width="1000" height="600"')
  })
  test('a notebook is its pages', async () => {
    const pages = writeCanvas({
      ...emptyCanvas(),
      nodes: [{ id: 'p', type: 'page', paper: 'a4', pattern: 'lines', x: -397, y: 0, width: 794, height: 1123 }],
    })
    publish(await addNote('Sketch.pages', pages), 'sketch-a1')
    const page = await open('/p/sketch-a1')
    expect(page.status).toBe(200)
    expect(page.text).toContain('class="paper"')
    expect(page.text).toContain('class="rule"')
  })
})
describe('a published database', () => {
  test('is a read-only table of its rows, naming published notes by link', async () => {
    publish(await addNote('Books/Dune.md', '---\nstatus: reading\n---\n'), 'dune-a1')
    await addNote('Books/Emma.md', '---\nstatus: "[@Mira](orden://person/ab-12)"\n---\n')
    await addNote('Elsewhere.md', '# Not a book\n')
    const yaml = [
      'filters: file.inFolder("Books")',
      'properties:',
      '  note.status:',
      '    displayName: "With [@Mira](orden://person/ab-12)"',
      'views:',
      '  - type: table',
      '    name: All',
      '    order:',
      '      - file.name',
      '      - note.status',
      '',
    ].join('\n')
    const hash = 'b'.repeat(64)
    await env.NOTES.put(`blobs/${hash}`, yaml)
    env.db
      .prepare(
        `insert into notes (id, space_id, path, seq, version, updated_at, deleted, size, hash, kind)
         values ('base-1', ?, 'Books.base', 99, 1, 1, 0, ?, ?, 'file')`,
      )
      .run(space, yaml.length, hash)
    publish('base-1', 'books-a1')
    const page = await open('/p/books-a1')
    expect(page.status).toBe(200)
    expect(page.text).toContain('<th>Name</th><th>With @Mira</th>')
    expect(page.text).toContain('<a href="/p/dune-a1">Dune</a>')
    expect(page.text).toContain('<td>Emma</td><td>@Mira</td>')
    expect(page.text).not.toContain('Elsewhere')
  })
})
describe('the preview of a note', () => {
  test('is the same page, before it is published, light or dark as asked', async () => {
    const note = await addNote('Trip.md', '# Trip\n\nFirst day.\n')
    const shown = async (theme: 'light' | 'dark', options = {}) => {
      const answer = await previewPublished(env, space, note, options, theme, 'https://orden.so')
      return { status: answer.status, headers: answer.headers, text: await answer.text() }
    }
    const dark = await shown('dark')
    expect(dark.status).toBe(200)
    expect(dark.text).toContain('<html lang="en" data-pointer="hand" data-theme="dark">')
    expect(dark.text).toContain('First day.')
    expect(dark.text).toContain('<base href="https://orden.so/">')
    expect(dark.text).toContain('by Ada Lovelace')
    expect(dark.headers.get('cache-control')).toBe('private, no-store')
    const light = await shown('light', { byline: false })
    expect(light.text).toContain('data-theme="light"')
    expect(light.text).not.toContain('Ada Lovelace')
    expect((await open('/p/trip-a1')).status).toBe(404)
  })
  test('of a note that is gone is not found', async () => {
    const answer = await previewPublished(env, space, 'nothing', {}, 'light', 'https://orden.so')
    expect(answer.status).toBe(404)
  })
})
describe('the Worker', () => {
  test('answers a published note at /p on the site', async () => {
    const note = await addNote('Trip.md', '# Trip\n')
    publish(note, 'trip-a1')
    const page = await call(env, '/p/trip-a1')
    expect(page.status).toBe(200)
    expect(page.text).toContain('<h1 id="trip">Trip</h1>')
    expect(page.text).toContain('<link rel="canonical" href="https://orden.so/p/trip-a1">')
  })
})
describe('protected notes stay out of what is published (lxorb/orden-issues#1033)', () => {
  const protect = async (ways: Record<string, string>) => {
    const put = await call(env, `/v1/protected/spaces/${space}`, { method: 'PUT', token, body: { protected: ways } })
    expect(put.status, put.text).toBe(200)
  }
  const ask = (note: string, method: 'PUT' | 'GET', tail = '') =>
    call<{ error?: string }>(env, `/v1/spaces/${space}/publish/${note}${tail}`, {
      method,
      token,
      ...(method === 'PUT' ? { body: {} } : {}),
    })
  test('a protected note is refused with a word why, and its preview too', async () => {
    const diary = await addNote('Diary/Day.md', '# Day\n\nWhat I felt.\n')
    const open = await addNote('Open.md', '# Open\n')
    await protect({ Diary: 'password' })
    const refused = await ask(diary, 'PUT')
    expect(refused.status).toBe(422)
    expect(refused.json.error).toBe('Protected notes are not published.')
    expect((await ask(diary, 'GET', '/preview')).status).toBe(422)
    expect((await ask(diary, 'GET')).json).toEqual({ published: null })
    expect((await ask(open, 'PUT')).status).toBe(200)
  })
  test('a whole protected space publishes nothing', async () => {
    const note = await addNote('Plan.md', '# Plan\n')
    await protect({ '': 'device' })
    expect((await ask(note, 'PUT')).status).toBe(422)
  })
  test('a note published before it was protected is gone, from its page and from every page that names it', async () => {
    const diary = await addNote('Diary/Day.md', '# Day\n\nWhat I felt.\n')
    publish(diary, 'day-a1')
    publish(await addNote('Hub.md', '# Hub\n\nSee [[Day]].\n\n![[Diary/Day]]\n'), 'hub-a1')
    expect((await open('/p/hub-a1')).text).toContain('href="/p/day-a1"')
    expect((await open('/p/hub-a1')).text).toContain('What I felt.')
    await protect({ 'Diary/Day.md': 'password' })
    expect((await open('/p/day-a1')).status).toBe(404)
    expect((await previewPublished(env, space, diary, {}, 'light', 'https://orden.so')).status).toBe(404)
    const hub = await open('/p/hub-a1')
    expect(hub.status).toBe(200)
    expect(hub.text).not.toContain('/p/day-a1')
    expect(hub.text).not.toContain('What I felt.')
  })
  test('pictures and files in a protected folder are neither shown nor served', async () => {
    const picture = file(64, 3)
    const paper = file(64, 4)
    for (const [one, type] of [
      [picture, 'image/png'],
      [paper, 'application/pdf'],
    ] as const) {
      const put = await call(env, `/v1/blobs/${one.hash}?space=${space}`, {
        method: 'PUT',
        token,
        raw: one.bytes,
        headers: { 'content-type': type },
      })
      expect(put.status, put.text).toBe(201)
    }
    const files = [{ path: 'Diary/paper.pdf', hash: paper.hash }]
    env.db.prepare('update spaces set files = ? where id = ?').run(JSON.stringify(files), space)
    env.db
      .prepare(
        `insert into notes (id, space_id, path, seq, version, updated_at, deleted, size, hash, kind)
         values ('photo-1', ?, 'Diary/photo.png', 98, 1, 1, 0, 64, ?, 'file')`,
      )
      .run(space, picture.hash)
    const note = await addNote('Trip.md', `# Trip\n\n![shot](/i/${picture.hash}.png)\n\n![[paper.pdf]]\n`)
    publish(note, 'trip-a1')
    expect((await open('/p/trip-a1')).text).toContain(`href="/i/${paper.hash}.pdf"`)
    expect((await call(env, `/i/${picture.hash}.png`)).status).toBe(200)
    await protect({ Diary: 'password' })
    const page = await open('/p/trip-a1')
    expect(page.status).toBe(200)
    expect(page.text).not.toContain(`href="/i/${paper.hash}.pdf"`)
    expect((await call(env, `/i/${paper.hash}.pdf`)).status).toBe(404)
    expect((await call(env, `/i/${picture.hash}.png`)).status).toBe(404)
  })
})

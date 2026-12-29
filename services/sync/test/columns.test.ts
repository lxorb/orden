import { describe, expect, test, vi } from 'vitest'
import { staysInside } from '@orden/markdown/paths'
import { call, joined, signIn } from './harness'
import { type Field, spaceFields } from './space-field'

const { at, put, listed, member } = spaceFields()
const named = (count: number, value: unknown, name = (one: number) => String(one)) =>
  Object.fromEntries(Array.from({ length: count }, (_, one) => [name(one), value]))
const picture = (length: number) => `data:image/png;base64,${'A'.repeat(length - 24)}==`
const OUTSIDE = ['/etc', '../secret', 'a/../../b', String.raw`C:\secret`, 'C:/secret', 'two\nnames']
const outside = (value: unknown) => Object.fromEntries(OUTSIDE.map((path) => [path, value]))
const DRAWN = {
  filter: 'tag:work -path:archive',
  orphans: false,
  attachments: true,
  groups: [{ query: 'tag:work', colour: 2 }],
  spread: 1.5,
  gather: false,
  distance: 60,
  push: 220,
  arrows: true,
  sized: false,
  lines: 3,
  fade: 0.5,
  depth: 2,
}
const COLUMNS: {
  field: Field
  empty: unknown
  whole: unknown
  cleaned: [sent: unknown, kept: unknown][]
  refused: [sent: unknown, status: number, says: string][]
}[] = [
  {
    field: 'archived',
    empty: {},
    whole: { 'Old/2019': 1_700_000_000_000, 'Taken back.md': -1_700_000_900_000 },
    cleaned: [
      [
        { 'Plan.md': 5, ...outside(5), '': 5, 'Half.md': 1.5, 'Never.md': 0, 'Word.md': 'soon', Deep: { at: 1 } },
        { 'Plan.md': 5 },
      ],
      [JSON.parse('{"__proto__": 7}'), JSON.parse('{"__proto__": 7}')],
    ],
    refused: [
      [[], 400, 'archived must be a map'],
      [named(1001, 1), 400, 'a space keeps at most 1000 archived paths'],
      [
        named(1000, 1_700_000_000_000, (one) => `${'p'.repeat(280)}${one}`),
        413,
        'that is more archived paths than a space holds',
      ],
    ],
  },
  {
    field: 'arranged',
    empty: {},
    whole: { '': ['Work', 'Read me.md'], Work: ['Plan.md', 'Ideas'], 'Work/..hidden': ['Best.md'] },
    cleaned: [
      [
        { Work: ['b.md', 'a.md', 'b.md', 'x/y.md', '..', '.', String.raw`..\x`, 'two\nnames', '', 7, null] },
        { Work: ['b.md', 'a.md', String.raw`..\x`, 'two\nnames'] },
      ],
      [{ Work: ['a.md'], ...outside(['a.md']), None: [], Word: 'a.md', Map: { 0: 'a.md' } }, { Work: ['a.md'] }],
      [
        { Work: Object.keys(named(501, 1, (one) => `${one}.md`)) },
        { Work: Object.keys(named(500, 1, (one) => `${one}.md`)) },
      ],
      [JSON.parse('{"__proto__":["a.md"]}'), JSON.parse('{"__proto__":["a.md"]}')],
    ],
    refused: [
      ['Plan.md', 400, 'arranged must be a map'],
      [named(201, ['a.md']), 400, 'arranged holds at most 200 folders'],
      [
        named(
          200,
          Array.from({ length: 12 }, (_, one) => `${'n'.repeat(200)}${one}.md`),
        ),
        413,
        'that is more arranged folders than a space holds',
      ],
    ],
  },
  {
    field: 'excluded',
    empty: [],
    whole: ['Archive', 'Work/Old plan.md'],
    cleaned: [
      [
        ['b', 'a', 'b', ...OUTSIDE, '', 7, { glob: '*' }, 'x'.repeat(301)],
        ['b', 'a'],
      ],
    ],
    refused: [
      [{}, 400, 'excluded must be a list'],
      [Object.keys(named(201, 1)), 400, 'a space leaves out at most 200 paths'],
      [
        Object.keys(named(200, 1, (one) => `${'📦'.repeat(70)}${one}`)),
        413,
        'that is more paths than a space leaves out',
      ],
    ],
  },
  {
    field: 'graph',
    empty: {},
    whole: DRAWN,
    cleaned: [
      [{ arrows: 'yes', sized: true, curvature: 3, lines: 'thick' }, { sized: true }],
      [
        { spread: 400, fade: 40, distance: 900, push: 9000, lines: 9, depth: 9 },
        { spread: 4, fade: 4, distance: 96, push: 400, lines: 3, depth: 5 },
      ],
      [
        { spread: 0, fade: 0, distance: 1, push: 1, lines: 0, depth: 0 },
        { spread: 0.25, fade: 0.25, distance: 12, push: 40, lines: 1, depth: 1 },
      ],
      [
        { groups: [{ query: 'a', colour: 99 }, { query: '' }, { colour: 3 }] },
        {
          groups: [
            { query: 'a', colour: 6 },
            { query: '', colour: 1 },
          ],
        },
      ],
    ],
    refused: [
      [[], 400, 'graph must be an object'],
      [{ filter: 'a'.repeat(201) }, 400, 'a filter is at most 200 characters'],
      [
        { groups: Array.from({ length: 7 }, () => ({ query: 'a', colour: 1 })) },
        400,
        'a space colours at most 6 groups',
      ],
    ],
  },
  {
    field: 'icons',
    empty: {},
    whole: { Work: 'Briefcase', 'Work/..hidden': '📚', Travel: picture(2048), Mask: `mask:${picture(2043)}` },
    cleaned: [
      [
        {
          Work: 'Folder',
          ...outside('Folder'),
          '': 'Folder',
          Svg: 'data:image/svg+xml;base64,PHN2Zz4=',
          Long: picture(2049),
          Words: 'open folder',
          Way: 'Work/Ideas',
          Seven: 7,
        },
        { Work: 'Folder' },
      ],
    ],
    refused: [
      ['Briefcase', 400, 'icons must be a map'],
      [named(401, 'Folder'), 400, 'icons holds at most 400 folders'],
    ],
  },
  {
    field: 'tints',
    empty: {},
    whole: { Work: 'violet', 'Work/Ideas': 'some-future-accent' },
    cleaned: [
      [
        {
          Work: 'violet',
          ...outside('teal'),
          Hex: '#ff0000',
          Path: 'a/b',
          Upper: 'Violet',
          Long: 'a'.repeat(33),
          Seven: 7,
        },
        { Work: 'violet' },
      ],
    ],
    refused: [
      [['violet'], 400, 'tints must be a map'],
      [named(401, 'violet'), 400, 'tints holds at most 400 folders'],
    ],
  },
  {
    field: 'sort',
    empty: 'name',
    whole: 'modified-desc',
    cleaned: [],
    refused: ['sideways', '', 3, null].map((sent) => [
      sent,
      400,
      'sort is one of name, name-desc, modified-desc, modified-asc, created-desc, created-asc, manual',
    ]),
  },
  {
    field: 'vault',
    empty: null,
    whole: 'Extras/Vorlagen',
    cleaned: [],
    refused: [null, 3, 'x'.repeat(301), ...OUTSIDE].map((sent) => [
      sent,
      400,
      'vault is the templates folder, or empty for none',
    ]),
  },
]
describe.each(COLUMNS)('the $field of a space', ({ field, empty, whole, cleaned, refused }) => {
  test('start empty, are kept whole, and everybody in the space reads the same', async () => {
    expect(await listed(field)).toEqual(empty)
    const ahead = Date.now() + 60_000
    at.env.db.prepare('update spaces set updated_at = ?').run(ahead)
    const set = await put(field, whole)
    expect(set.status).toBe(200)
    expect(set.json[field]).toEqual(whole)
    expect(await listed(field, await member('read'))).toEqual(whole)
    expect(await listed('updatedAt')).toBeGreaterThan(ahead)
  })
  test('are written only by those who may write in the space', async () => {
    expect((await put(field, whole, { as: await member('read') })).status).toBe(403)
    expect((await put(field, whole, { as: await signIn(at.env, 'e@f.dev') })).status).toBe(404)
    expect((await put(field, whole, { as: null })).status).toBe(401)
    expect((await put(field, whole, { id: 'nope' })).status).toBe(404)
    expect(await listed(field)).toEqual(empty)
  })
  test('refuse what they cannot hold, and stay as they were', async () => {
    await put(field, whole)
    for (const [sent, status, says] of refused) {
      const answer = await put(field, sent)
      expect([answer.status, answer.json.error]).toEqual([status, says])
    }
    expect(await listed(field)).toEqual(whole)
  })
  test('keep only what belongs in them, on the way in and on the way out', async () => {
    for (const [sent, kept] of cleaned) {
      expect((await put(field, sent)).json[field]).toEqual(kept)
      expect(await listed(field)).toEqual(kept)
      at.env.db.prepare(`update spaces set ${field} = ? where id = ?`).run(JSON.stringify(sent), at.space)
      expect(await listed(field)).toEqual(kept)
    }
    for (const raw of field === 'vault' ? [] : ['not json', '7', 'null', Array.isArray(empty) ? '{}' : '["Work"]']) {
      at.env.db.prepare(`update spaces set ${field} = ? where id = ?`).run(raw, at.space)
      expect(await listed(field)).toEqual(empty)
    }
  })
})
test.each([
  ['archived', { 'a.md': 1 }, { 'b.md': 2 }],
  ['arranged', { '': ['a.md'] }, { '': ['b.md'] }],
  ['bookmarks', [{ kind: 'note', path: 'a.md', text: '' }], [{ kind: 'note', path: 'b.md', text: '' }]],
  ['excluded', ['a'], ['b']],
  ['graph', { filter: 'a' }, { filter: 'b' }],
  ['tints', { a: 'teal' }, { b: 'violet' }],
] as const)('a change to the %s made from an older list writes over nothing', async (field, one, other) => {
  const based = async () => ({ ...(field === 'tints' ? { icons: {} } : {}), [field]: await listed(field) })
  const [first, empty] = [await based(), await listed(field)]
  expect((await put(field, one, { was: first })).status).toBe(200)
  const late = await put(field, other, { was: first })
  expect([late.status, late.json[field]]).toEqual([409, one])
  const was = await based()
  const { DB } = at.env
  const prepare = DB.prepare.bind(DB)
  const writes = field === 'bookmarks' ? 'insert into space_bookmarks' : 'update spaces set'
  const table = field === 'bookmarks' ? 'space_bookmarks' : 'spaces'
  vi.spyOn(DB, 'prepare').mockImplementation((sql) => {
    if (sql.startsWith(writes)) at.env.db.prepare(`update ${table} set ${field} = ?`).run(JSON.stringify(empty))
    return prepare(sql)
  })
  const between = await put(field, other, { was })
  expect([between.status, between.json[field]]).toEqual([409, empty])
  expect(await listed(field)).toEqual(empty)
})
test('a change says what it was made from in any order, and only of what it writes', async () => {
  await put('graph', { filter: 'a', arrows: true })
  expect((await put('graph', {}, { was: { graph: { arrows: true, filter: 'a' } } })).status).toBe(200)
  await put('tints', { b: 'violet', a: 'teal' })
  expect((await put('tints', {}, { was: { tints: { a: 'teal', b: 'violet' }, icons: {} } })).status).toBe(200)
  expect((await put('icons', { a: 'Folder' }, { was: { icons: {} } })).status).toBe(200)
  expect((await put('icons', {}, { was: {} })).status).toBe(409)
})
test('every one of the 400 folders a space dresses may wear a picture, and no more bytes than that', async () => {
  const all = named(400, picture(2048), (one) => `Projects/${one} folder`)
  expect((await put('icons', all)).status).toBe(200)
  expect(await listed('icons')).toEqual(all)
  const deep = (value: string) => named(400, value, (one) => `${'x'.repeat(296)}${one}`)
  const heavy = await call(at.env, `/v1/spaces/${at.space}/icons`, {
    method: 'PUT',
    token: at.token,
    body: { icons: deep(picture(2048)), tints: deep('b'.repeat(32)) },
  })
  expect(heavy.status).toBe(413)
  expect(heavy.json.error).toBe('that is more folder icons than a space holds')
  expect(await listed('icons')).toEqual(all)
})
test('the list of spaces leaves out what one space keeps, however much that is (lxorb/orden-issues#3002)', async () => {
  const read = async (path: string, token = at.token) => await call(at.env, `/v1/spaces${path}`, { token })
  for (const { field, whole } of COLUMNS) await put(field, whole)
  const here = async (path: string) => (await read(path)).json.spaces.find((one) => one.id === at.space)
  const [full, apart] = [await here(''), await here('?setup=apart')]
  const setup = await read(`/${at.space}/setup`, await member('read'))
  expect({ ...apart, ...setup.json }).toEqual(full)
  const apartFrom = Object.keys(setup.json).filter((one) => !(one in apart!))
  expect(apartFrom.sort()).toEqual(COLUMNS.map((one) => one.field).sort())
  expect((await read(`/${at.space}/setup`, await signIn(at.env, 'e@f.dev'))).status).toBe(404)
  at.env.db.prepare('update spaces set icons = ? where id = ?').run('x'.repeat(8 * 1024 * 1024), at.space)
  expect((await read('')).status).toBe(413)
  expect(Object.keys((await here('?setup=apart'))!)).toEqual(Object.keys(apart!))
})
test('the colours stay when a request says nothing about them', async () => {
  await put('tints', { Work: 'violet' })
  expect((await put('icons', { Work: 'Folder' })).json.tints).toEqual({ Work: 'violet' })
  expect(await listed('tints')).toEqual({ Work: 'violet' })
})
test('a space wears a picture itself, and takes it off again', async () => {
  const patch = async (icon: unknown) =>
    await call(at.env, `/v1/spaces/${at.space}`, { method: 'PATCH', token: at.token, body: { icon, tint: 'violet' } })
  expect((await patch(picture(2048))).json.space).toMatchObject({ icon: picture(2048), tint: 'violet' })
  for (const wrong of [picture(2049), 'data:image/svg+xml;base64,PHN2Zz4=']) {
    expect((await patch(wrong)).status).toBe(400)
  }
  expect(await listed('icon')).toBe(picture(2048))
  expect((await patch(null)).json.space.icon).toBeNull()
})
describe('the vault a space came from', () => {
  test('a named templates folder beats none, and of two named ones the first told stays', async () => {
    expect((await put('vault', '')).json.vault).toBe('')
    expect((await put('vault', 'Vorlagen')).json.vault).toBe('Vorlagen')
    expect((await put('vault', 'Templates')).json.vault).toBe('Vorlagen')
    expect((await put('vault', '')).json.vault).toBe('Vorlagen')
  })
  test('is told to somebody a single note was shared with', async () => {
    const made = await call(at.env, `/v1/spaces/${at.space}/notes`, {
      token: at.token,
      body: { path: 'Plan.md', content: '- [ ] Ship 📅 2026-10-06\n' },
    })
    const friend = await joined(at.env, at.token, at.space, 'friend@example.com', 'read', { item: made.json.note.id })
    const vault = async () => {
      const { json } = await call<{ shared: { space: { vault: boolean } }[] }>(at.env, '/v1/shared', { token: friend })
      return json.shared.map((one) => one.space.vault)
    }
    expect(await vault()).toEqual([false])
    await put('vault', '')
    expect(await vault()).toEqual([true])
  })
})
test('a path stays inside the space', () => {
  for (const path of ['Read me.md', 'a/b/Read me.md', '..hidden/x.md']) expect(staysInside(path), path).toBe(true)
  for (const path of [
    ...OUTSIDE,
    'c:/x.pdf',
    String.raw`\\server\share\x.pdf`,
    String.raw`back\slash.md`,
    '..',
    'a/..',
    'a\u0000b.md',
  ]) {
    expect(staysInside(path), path).toBe(false)
  }
})

import { beforeEach, describe, expect, test, vi } from 'vitest'
import { call, signIn, testEnv, type TestEnv } from './harness'
import { computer, hubs } from './hub-fakes'

let env: TestEnv
let token: string
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
  env.db.exec("update users set settings = '{}'")
})
const patch = (body: unknown, as = token) => call(env, '/v1/settings', { method: 'PATCH', token: as, body })
const raw = (sent: string) =>
  call(env, '/v1/settings', { method: 'PATCH', token, raw: sent, headers: { 'content-type': 'application/json' } })
const kept = async () => (await call(env, '/v1/settings', { token })).json.settings
const LOOK = {
  theme: 'file:rose',
  scheme: 'dark',
  values: { '*': { accent: 'teal' }, 'file:rose': { dim: 20 } },
  css: '[data-theme=dark] { --bg: #000; }',
}
const HOURS = { days: [1, 2, 3, 4, 5], from: 540, to: 1080 }
const many = (count: number, name: (at: number) => string) => Array.from({ length: count }, (_, at) => name(at))
const letter = (at: number) => String.fromCharCode(97 + at)
const AWKWARD_KEYS = {
  'paragraph.heading-down': 'Mod--',
  'paragraph.ordered-list': 'Mod-Shift-[',
  'format.clear': 'Mod-\\',
  'format.code': 'Mod-Shift-`',
  'app.zoom-in': 'Mod-Shift-=',
  'table.below': 'ArrowDown',
  'edit.redo.alt': 'Ctrl-Shift-z',
  'app.quick-question': 'Mod Mod',
}
const SWITCHES = [
  'mobileSeen',
  'vim',
  'chatPreviews',
  'chatSound',
  'quietMarks',
  'confirmMove',
  'confirmCopy',
  'confirmDelete',
  'confirmArchive',
  'confirmRestore',
  'tourSeen',
  'setupOwed',
  'developer',
]
const SETS = ['default', 'notion', 'obsidian', 'vscode']
const TAKES: [name: string, taken: unknown[], refused: unknown[]][] = [
  ...SWITCHES.map((name): [string, unknown[], unknown[]] => [name, [true, false], ['yes', 1, null]]),
  ['attachments', ['space', 'note', 'named'], ['vault', true, null]],
  [
    'preset',
    [...SETS, ...SETS.map((one) => `custom-${one}`), 'vim', 'custom'],
    ['emacs', 'custom-emacs', 'custom-custom', '', 7, null, ['vim']],
  ],
  ['ownShortcuts', [{ 'format.bold': 'Mod-Alt-b', 'app.save': null, 'app.new': 'default' }, {}], [[], null, 'Mod-b']],
  ['recoveryEvery', [0, 1, 5, 15], [3, '5']],
  ['recoveryDays', [1, 7, 30], [0, 365]],
  ['weekStart', [1, 6, 0, null], [3, '1', true]],
  ['archivedSpaces', [[]], ['a1', null, {}]],
  ['hiddenKinds', [['canvas', 'online'], null, ['something-new']], ['canvas', 7, {}]],
  [
    'shortcuts',
    [
      { 'format.bold': 'Mod-Alt-b', 'app.save': 'F2' },
      { 'format.bold': null },
      { 'something.new': 'Mod-9' },
      AWKWARD_KEYS,
    ],
    [[], 'Mod-b', null],
  ],
  [
    'chatHours',
    [HOURS, null],
    [
      { days: [8], from: 0, to: 60 },
      { days: [1], from: 0, to: 1440 },
    ],
  ],
  ['look', [LOOK], [{ ...LOOK, scheme: 'sepia' }, { ...LOOK, theme: 'file:../x' }, 'dark']],
]
describe('account settings', () => {
  test.each(TAKES)('%s takes what the app offers and nothing else', async (name, taken, refused) => {
    expect(await kept()).toEqual({})
    for (const value of taken) {
      const set = await patch({ [name]: value })
      expect(set.status, JSON.stringify(value)).toBe(200)
      expect(set.json.settings).toEqual({ [name]: value })
      expect(await kept()).toEqual({ [name]: value })
    }
    const other = name === 'tourSeen' ? 'vim' : 'tourSeen'
    for (const [at, value] of refused.entries()) {
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const { settings } = (await patch({ [name]: value, [other]: at % 2 > 0 })).json
      expect(settings, JSON.stringify(value)).toEqual({ [name]: taken.at(-1), [other]: at % 2 > 0 })
      expect(said.mock.calls.join(), JSON.stringify(value)).toContain(`"names":"${name}"`)
      said.mockRestore()
    }
  })
  test('one archived space or kind that is none leaves the ones beside it', async () => {
    const stranger = await signIn(env, 'c@d.dev')
    const made = async (as: string, name: string): Promise<string> =>
      (await call(env, '/v1/spaces', { token: as, body: { name } })).json.space.id
    const [old, binned, gone, theirs] = [
      await made(token, 'Old'),
      await made(token, 'Binned'),
      await made(token, 'Gone'),
      await made(stranger, 'Theirs'),
    ]
    for (const id of [binned, gone]) await call(env, `/v1/spaces/${id}`, { method: 'DELETE', token })
    env.db.prepare('update spaces set deleted_at = null where id = ?').run(gone)
    const archivedSpaces = [gone, old, 7, theirs, binned, 'none', old]
    const kinds = many(40, (at) => `k${letter(at % 26)}${letter(at >> 4)}`)
    const { settings } = (await patch({ archivedSpaces, hiddenKinds: ['Canvas', 1, ...kinds, ...kinds] })).json
    expect(settings).toEqual({ archivedSpaces: [old, binned], hiddenKinds: kinds.slice(0, 32) })
  })
  test('nothing but its own fields is kept with the hours of a chat or a look', async () => {
    const more = 'x'.repeat(100_000)
    const { settings } = (await patch({ chatHours: { ...HOURS, more }, look: { ...LOOK, more } })).json
    expect(settings).toEqual({ chatHours: HOURS, look: LOOK })
  })
  test('a change leaves the rest as it was', async () => {
    await patch({ vim: true, look: LOOK })
    expect((await patch({})).json.settings).toEqual({ vim: true, look: LOOK })
    expect((await patch({ preset: 'obsidian' })).json.settings).toEqual({ vim: true, look: LOOK, preset: 'obsidian' })
  })
  test('are the account’s alone', async () => {
    const other = await signIn(env, 'c@d.dev')
    await patch({ vim: true })
    expect((await call(env, '/v1/settings', { token: other })).json.settings).not.toHaveProperty('vim')
    expect((await call(env, '/v1/settings')).status).toBe(401)
  })
  test('a key the account cannot hold leaves the keys beside it changed', async () => {
    const good = { 'format.bold': 'Mod-Alt-b', 'app.quick-question': 'Ctrl Ctrl' }
    const bad = { 'format.italic': 'Hyper-b', 'format.code': 7, '../etc': 'Mod-b' }
    const set = await patch({ shortcuts: { ...bad, ...good }, ownShortcuts: { ...bad, ...good }, vim: true })
    expect(set.json.settings).toEqual({ shortcuts: good, ownShortcuts: good, vim: true })
  })
  test('hold a key of one’s own for every command beside a long stylesheet', async () => {
    const look = { ...LOOK, css: `:root { --bg: #000; }${' '.repeat(20 * 1024)}` }
    const ids = many(310, (at) => `app.a-command-of-this-${at}`)
    const every = Object.fromEntries(ids.map((id) => [id, 'Mod-Alt-Shift-F12']))
    const all = { look, shortcuts: every, ownShortcuts: every }
    expect((await patch(all)).json.settings).toEqual(all)
  })
  test('never carry the key, and say only whether there is one', async () => {
    await patch({ glassesKey: 'sk-proj-AbC123-_xyz' })
    const read = await call(env, '/v1/settings', { token })
    expect(read.json.settings).toEqual({})
    expect(read.json.key).toEqual({ set: false, tail: '' })
  })
  test('tell every device of the account that they moved', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const running = hubs(env)
      env.HUB = running.HUB
      const laptop = await computer(env, running, 'owner@example.com', 'Laptop')
      const phone = await computer(env, running, 'owner@example.com', 'Phone')
      const stranger = await computer(env, running, 'stranger@example.com', 'Stranger')
      expect((await patch({ look: LOOK }, laptop.token)).status).toBe(200)
      expect(phone.socket.take()).toEqual([{ t: 'settings' }])
      expect(laptop.socket.take()).toEqual([{ t: 'settings' }])
      expect(stranger.socket.take()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('a name that is not a setting', () => {
  test('is left out, even when Object has one of its own, and nothing else changes', async () => {
    await patch({ vim: true })
    expect((await patch([true])).status).toBe(400)
    for (const name of ['colour', '__proto__', 'constructor', 'toString', 'hasOwnProperty'])
      expect((await raw(`{"${name}":{"vim":false}}`)).json, name).toEqual({ settings: { vim: true } })
    expect(env.db.prepare('select settings from users').get()).toEqual({ settings: '{"vim":true}' })
  })
})
describe('a setting the app no longer has', () => {
  const OLD = {
    spellWords: ['orden', 'tauri'],
    pull: 'app.palette',
    undatedInToday: false,
    ligatures: 'code',
    silent: true,
    canvasTurns: false,
    canvasTurnSnaps: true,
    chatKeywords: ['thesis'],
    hardBreaks: true,
    glassesBreak: 2,
    glassesLineNumbers: false,
    glassesPageNumber: true,
    glassesVoice: true,
    glassesCompaction: 'collapse',
    glassesScroll: 'paged',
    glassesMarks: { bold: true },
    glassesWords: { next: 'vorwärts' },
    glassesSeen: true,
    glassesModel: 'gpt-6-astra',
    glassesEffort: 'high',
    opencode: { model: 'anthropic/claude-sonnet-4-5' },
  }
  test.each(Object.entries(OLD))(
    '%s is taken from an older app, whatever its shape, and kept nowhere',
    async (name, value) => {
      for (const sent of [value, { not: 'what it was' }]) {
        const set = await patch({ [name]: sent, vim: true })
        expect(set.status).toBe(200)
        expect(set.json.settings).toEqual({ vim: true })
      }
    },
  )
  test('is left where an older version stored it, and no longer read', async () => {
    env.db.prepare('update users set settings = ?').run(JSON.stringify({ ...OLD, vim: true }))
    expect(await kept()).toEqual({ vim: true })
    await patch({ vim: false })
    const held = env.db.prepare('select settings from users').get() as { settings: string }
    expect(JSON.parse(held.settings)).toEqual({ ...OLD, vim: false })
  })
})

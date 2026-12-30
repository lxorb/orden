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
  ['archivedSpaces', [['a1B2-c3', 'x_9'], []], ['a1', ['a/b'], ['a1', 'a1'], many(101, (at) => `s${at}`), null]],
  [
    'hiddenKinds',
    [['canvas', 'online'], null, ['something-new']],
    ['canvas', ['Canvas'], ['canvas', 'canvas'], [1], many(33, (at) => `k${letter(at % 26)}${letter(at >> 4)}`)],
  ],
  [
    'toolbar',
    [['format.bold', 'paragraph.quote'], null, [], ['something.new']],
    [
      ['Format Bold'],
      ['../etc'],
      [7],
      'format.bold',
      ['format.bold', 'format.bold'],
      ['a'.repeat(65)],
      many(25, (at) => `app.thing-${at}`),
    ],
  ],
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
    for (const value of refused) expect((await patch({ [name]: value })).status, JSON.stringify(value)).toBe(400)
    expect(await kept()).toEqual({ [name]: taken.at(-1) })
  })
  test('a refusal says what is taken', async () => {
    expect((await patch({ attachments: 'vault' })).json.error).toBe('attachments must be one of space, note, named')
    expect((await patch({ vim: 1 })).json.error).toBe('vim must be true or false')
    expect((await patch({ toolbar: ['a', 'a'] })).json.error).toBe('a is on the toolbar twice')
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
  test('hold a key of one’s own for every command, and 32 KB in all beside a theme of any size', async () => {
    const css = `:root { --bg: #000; }${' '.repeat(20 * 1024)}`
    expect((await patch({ look: { ...LOOK, css } })).status).toBe(200)
    expect((await patch({ vim: true })).status).toBe(200)
    const keys = (count: number, word: string) =>
      Object.fromEntries(many(count, (at) => `app.${word}-${at}`).map((id) => [id, 'Mod-Alt-Shift-F12']))
    const every = keys(310, 'a-command-of-this')
    expect((await patch({ shortcuts: every, ownShortcuts: every })).status).toBe(200)
    expect((await patch({ shortcuts: keys(400, 'thing'.repeat(11)) })).status).toBe(413)
  })
  test('never carry the key, and say only whether there is one', async () => {
    expect((await patch({ glassesKey: 'sk-proj-AbC123-_xyz' })).status).toBe(400)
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
  test('is refused, even when Object has one of its own, and nothing changes', async () => {
    await patch({ vim: true })
    expect((await patch([true])).status).toBe(400)
    for (const name of ['colour', '__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const answer = await raw(`{"${name}":{"vim":false}}`)
      expect(answer.status, name).toBe(400)
      expect(answer.json.error, name).toBe(`unknown setting ${name}`)
    }
    expect(await kept()).toEqual({ vim: true })
  })
  test('is said back only as far as it is worth saying', async () => {
    const { error } = (await patch({ [`weather${'A'.repeat(5000)}`]: true })).json
    expect(error).toBe(`unknown setting weather${'A'.repeat(57)}`)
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

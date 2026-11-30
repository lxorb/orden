import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const saved = vi.hoisted(() => [] as [string, unknown][])
const net = vi.hoisted(() => ({ down: false }))
vi.mock('../../accounts/src/client', async (actual) => ({
  ...(await actual<typeof import('../../accounts/src/client')>()),
  api: {
    saveSettings: (token: string, patch: unknown) => {
      if (net.down) return Promise.reject(new Error('offline'))
      saved.push([token, patch])
      return Promise.resolve({ settings: {} })
    },
  },
}))
const { chatSpaces, EXPERIMENTAL_WORD, hiddenKinds, kindsHere, panelHere, PASS_WORD, shownOf } =
  await import('./gates.svelte')
const { forgetDeveloper, hiddenOf, locked, mayHide, receive, setCoding, setKind, setWord } =
  await import('./kind-choice')
const { offeredKinds, newKinds } = await import('../../new-here/src/api')
const { newFileRows } = await (await import('../../row-menu/src/api')).rowMenus()
const { account } = await import('../../accounts/src/account.svelte')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
let token: string | null = null
let user: { id: string } | null = null
Object.defineProperty(account, 'accountToken', { get: () => token, configurable: true })
Object.defineProperty(account, 'user', { get: () => user, configurable: true })
let was: 'phone' | 'tablet' | 'desktop'
beforeEach(() => {
  was = viewport.device
  viewport.device = 'desktop'
  localStorage.clear()
  saved.length = 0
  hiddenKinds.restore()
})
afterEach(() => {
  viewport.device = was
  token = null
  user = null
  net.down = false
  vi.restoreAllMocks()
})
describe('the kinds offered', () => {
  const here = ['note', 'canvas', 'pages', 'web'] as const
  test('are every kind here that nobody turned off', () => {
    expect(shownOf(here, [])).toEqual(['note', 'canvas', 'pages', 'web'])
    expect(shownOf(here, ['canvas', 'web'])).toEqual(['note', 'pages'])
  })
  test('keep the first when another device turned all of these off', () => {
    expect(shownOf(here, ['note', 'canvas', 'pages', 'web'])).toEqual(['note'])
  })
  test('let any but the last one offered be turned off', () => {
    expect(mayHide('canvas', here, [])).toBe(true)
    expect(mayHide('note', here, ['canvas', 'pages'])).toBe(true)
    expect(mayHide('note', here, ['canvas', 'pages', 'web'])).toBe(false)
    expect(mayHide('web', here, ['web'])).toBe(false)
  })
})
describe('a stored list of kinds turned off', () => {
  test('keeps words, once each, in the order written', () => {
    expect(hiddenOf(['canvas', 'web', 'canvas'])).toEqual(['canvas', 'web'])
  })
  test('keeps a kind this version has never heard of', () => {
    expect(hiddenOf(['something-new'])).toEqual(['something-new'])
  })
  test('drops what could be no kind', () => {
    expect(hiddenOf(['Canvas', 3, '', 'web page', null, 'web'])).toEqual(['web'])
    expect(hiddenOf('canvas')).toEqual([])
    expect(hiddenOf(null)).toEqual([])
  })
})
describe('the kinds a device has', () => {
  test('are what is written, the AI chat, the online terminal and an application on a page in a browser', () => {
    expect(kindsHere()).toEqual(['note', 'canvas', 'pages', 'ai', 'online', 'web'])
  })
  test('take Pass in once Settings turns the password manager on', () => {
    setWord(EXPERIMENTAL_WORD, true)
    setWord(PASS_WORD, true)
    expect(kindsHere()).toEqual(['note', 'canvas', 'pages', 'ai', 'online', 'pass', 'web'])
    setWord(PASS_WORD, false)
    expect(kindsHere()).not.toContain('pass')
  })
  test('take the chat in with an account, once chats are on where it is made', () => {
    token = 'token'
    expect(kindsHere()).not.toContain('chat')
    chatSpaces.everywhere = true
    expect(kindsHere()).toContain('chat')
    chatSpaces.everywhere = false
  })
  test('leave the web and the AI chat out on a phone', () => {
    viewport.device = 'phone'
    expect(kindsHere()).not.toContain('web')
    expect(kindsHere()).not.toContain('ai')
  })
  test('and on a tablet', () => {
    viewport.device = 'tablet'
    expect(kindsHere()).not.toContain('web')
  })
})
describe('turning a kind off', () => {
  test('takes it out of the chooser and the file list, and nothing else', () => {
    setKind('canvas', false)
    expect(offeredKinds().map((one) => one.kind)).toEqual(['note', 'pages', 'ai', 'online', 'web'])
    expect(newFileRows().map((one) => one?.label)).toEqual(['New note', 'New notebook', 'New web page'])
    expect(newKinds().map((one) => one.kind)).toContain('canvas')
  })
  test('is undone by turning it on, and the default is stored as nothing', () => {
    setKind('canvas', false)
    expect(JSON.parse(localStorage.getItem('orden:hidden-kinds') ?? '[]')).toEqual(['canvas'])
    setKind('canvas', true)
    expect(hiddenKinds.offers('canvas')).toBe(true)
    expect(localStorage.getItem('orden:hidden-kinds')).toBeNull()
  })
  test('is refused for the last kind offered', () => {
    for (const kind of ['note', 'canvas', 'pages', 'ai', 'online'] as const) setKind(kind, false)
    expect(hiddenKinds.shown).toEqual(['web'])
    setKind('web', false)
    expect(hiddenKinds.shown).toEqual(['web'])
    expect(locked('web')).toBe(true)
  })
  test('is read back by the next run', () => {
    setKind('pages', false)
    hiddenKinds.hidden = []
    hiddenKinds.restore()
    expect(hiddenKinds.offers('pages')).toBe(false)
  })
})
describe('the account', () => {
  test('is told, and told null for every kind back on', () => {
    token = 'token'
    setKind('web', false)
    setKind('web', true)
    expect(saved.map(([, patch]) => patch)).toEqual([{ hiddenKinds: ['web'] }, { hiddenKinds: null }])
  })
  test('is followed, the last machine to change it winning', () => {
    receive({ hiddenKinds: ['canvas', 'something-new'] })
    expect(hiddenKinds.offers('canvas')).toBe(false)
    expect(hiddenKinds.hidden).toEqual(['canvas', 'something-new'])
    receive({ hiddenKinds: null })
    expect(hiddenKinds.offers('canvas')).toBe(true)
    expect(localStorage.getItem('orden:hidden-kinds')).toBeNull()
  })
  test('keeps a change it was not told of yet over the older list it still holds', () => {
    setWord(EXPERIMENTAL_WORD, true)
    token = 'token'
    receive({ hiddenKinds: [] })
    expect(hiddenKinds.hidden).toEqual([EXPERIMENTAL_WORD])
    expect(saved).toEqual([['token', { hiddenKinds: [EXPERIMENTAL_WORD] }]])
  })
  test('that never heard of it takes this machine’s list', () => {
    setKind('pages', false)
    token = 'token'
    receive({})
    expect(saved).toEqual([['token', { hiddenKinds: ['pages'] }]])
  })
})
describe('another account signing in on this window', () => {
  test("sees its own kinds or the defaults, never the last account's choices kept here, and the same account again keeps its own", () => {
    token = 'one'
    user = { id: 'one' }
    receive({})
    setKind('canvas', false)
    expect(hiddenKinds.hidden).toEqual(['canvas'])
    token = 'two'
    user = { id: 'two' }
    receive({})
    expect(hiddenKinds.hidden).toEqual([])
    receive({ hiddenKinds: ['pages'] })
    expect(hiddenKinds.hidden).toEqual(['pages'])
    receive({})
    expect(hiddenKinds.hidden).toEqual(['pages'])
  })
  test('that comes back finds what it still owes here, and the account is told that and nothing of the other', async () => {
    token = 'a'
    user = { id: 'a' }
    receive({})
    net.down = true
    setKind('canvas', false)
    await vi.waitFor(() => expect(hiddenKinds.hidden).toEqual(['canvas']))
    token = 'b'
    user = { id: 'b' }
    receive({})
    expect(hiddenKinds.hidden).toEqual([])
    net.down = false
    token = 'a'
    user = { id: 'a' }
    receive({})
    expect(hiddenKinds.hidden).toEqual(['canvas'])
    await vi.waitFor(() => expect(saved.at(-1)).toEqual(['a', { hiddenKinds: ['canvas'] }]))
    expect(saved.filter(([who]) => who === 'b')).toEqual([])
  })
})
describe('somebody who once said they write no code', () => {
  const coding = ['terminal', 'remote', 'online']
  test('has the terminals turned off once, and the old answer forgotten', () => {
    setKind('canvas', false)
    localStorage.setItem('orden:modes', JSON.stringify({ developer: false, vim: true }))
    forgetDeveloper()
    expect(hiddenKinds.hidden).toEqual(['canvas', ...coding])
    expect(JSON.parse(localStorage.getItem('orden:modes') ?? '{}')).toEqual({ vim: true })
    expect(JSON.parse(localStorage.getItem('orden:hidden-kinds') ?? '[]')).toEqual(['canvas', ...coding])
    setCoding(true)
    forgetDeveloper()
    expect(hiddenKinds.hidden).toEqual(['canvas'])
  })
  test('who said they do keeps them, the old answer forgotten too', () => {
    localStorage.setItem('orden:modes', JSON.stringify({ developer: true, vim: true }))
    forgetDeveloper()
    expect(hiddenKinds.hidden).toEqual([])
    expect(JSON.parse(localStorage.getItem('orden:modes') ?? '{}')).toEqual({ vim: true })
  })
  test('on the account has them turned off here, and the account is told so it asks no more', async () => {
    token = 'token'
    receive({ hiddenKinds: ['pages'], developer: false })
    expect(hiddenKinds.hidden).toEqual(['pages', ...coding])
    await vi.waitFor(() =>
      expect(Object.assign({}, ...saved.map(([, patch]) => patch))).toEqual({
        hiddenKinds: ['pages', ...coding],
        developer: true,
      }),
    )
  })
})
describe('an app that holds one part of Orden (#2286)', () => {
  test('Orden Notes offers notes, canvases and Pages, whatever else is switched on', () => {
    token = 'a'
    hiddenKinds.hidden = [EXPERIMENTAL_WORD, PASS_WORD]
    chatSpaces.everywhere = true
    expect(kindsHere('orden')).toContain('chat')
    for (const app of ['notes', 'todo', 'chat', 'track'] as const) {
      expect(kindsHere(app), app).toEqual(['note', 'canvas', 'pages'])
    }
    chatSpaces.everywhere = false
  })
  test('only the whole Orden has the todos, chats and time panels', () => {
    for (const panel of ['tasks', 'chats', 'time']) {
      expect(panelHere(panel, 'orden'), panel).toBe(true)
      expect(panelHere(panel, 'notes'), panel).toBe(false)
    }
    for (const panel of ['tree', 'search', 'outline', 'links']) {
      expect(panelHere(panel, 'notes'), panel).toBe(true)
    }
  })
})

import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const calls: { command: string; args: Record<string, unknown> }[] = []
let holding = false
let answer = (): void => undefined
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args })
    if (holding && command === 'web_menu_pick') return new Promise((done) => (answer = () => done(undefined)))
    return Promise.resolve(undefined)
  },
}))
const { DIVIDER } = await import('../../ui-kit/src/api')
const { asked, menuRows } = await import('./asked.svelte')
type MenuAsked = Parameters<typeof asked.showMenu>[0]
type MenuItem = MenuAsked['items'][number]
const { PAGE_MARKS, pageMark } = await import('./page-marks')
const { grants, siteOf } = await import('./permissions.svelte')
const { pages } = await import('./api')
beforeEach(() => {
  calls.length = 0
  holding = false
})
describe('a page’s context menu', () => {
  const row = (command: number, label: string, change: Partial<MenuItem> = {}): MenuItem => ({
    command,
    label,
    kind: 'command',
    enabled: true,
    checked: false,
    does: null,
    name: null,
    items: [],
    ...change,
  })
  const said: MenuAsked = {
    tab: 't',
    id: 7,
    x: 10,
    y: 20,
    zoom: 1.2,
    link: 'https://example.com/next',
    image: 'https://example.com/a.png',
    keys: true,
    items: [
      row(98, 'Open link in new tab', { does: 'open-link' }),
      row(99, 'Open image in new tab', { does: 'open-image' }),
      row(100, 'Copy image', { name: 'copy-image' }),
      row(-1, '', { kind: 'separator' }),
      row(101, 'Spell check', { kind: 'check', enabled: false, checked: true }),
      row(102, 'Writing direction', {
        kind: 'submenu',
        items: [row(103, 'Left to right', { kind: 'radio', checked: true })],
      }),
    ],
  }
  test('shows its rows as Orden’s in Chromium’s order: a new tab opens in Orden, any other row picks its command', async () => {
    const menu = said
    const picked: number[] = []
    const opened: string[] = []
    const rows = menuRows(menu, (one) => picked.push(one), { open: (url) => opened.push(url), mark: pageMark })
    expect(rows.map((one) => (one === DIVIDER ? '-' : one.label))).toEqual([
      'Open link in new tab',
      'Open image in new tab',
      'Copy image',
      '-',
      'Spell check',
      'Writing direction',
    ])
    const [link, image, copy, , check, sub] = rows
    if (!link || !image || !copy || !check || !sub) throw new Error('rows missing')
    link.run()
    image.run()
    copy.run()
    expect([opened, picked]).toEqual([['https://example.com/next', 'https://example.com/a.png'], [100]])
    expect([check.disabled, check.checked]).toEqual([true, true])
    const inner = await sub.more?.()
    expect(inner?.map((one) => (one === DIVIDER ? '-' : [one.label, one.checked]))).toEqual([['Left to right', true]])
  })
  test('gives each row the icon of what it does, and its kind’s when Chromium names nothing Orden knows', async () => {
    const menu = said
    const rows = menuRows(menu, () => undefined, { open: () => undefined, mark: pageMark })
    const marks = rows.map((one) => (one === DIVIDER ? null : one.icon))
    expect(marks).toEqual([
      PAGE_MARKS['open-link'],
      PAGE_MARKS['open-image'],
      PAGE_MARKS['copy-image'],
      null,
      pageMark(null, 'check'),
      pageMark(null, 'submenu'),
    ])
    expect(new Set([pageMark(null, 'command'), pageMark(null, 'check'), pageMark(null, 'submenu')]).size).toBe(3)
    const inner = await rows[5]?.more?.()
    expect(inner?.map((one) => one?.icon)).toEqual([pageMark(null, 'radio')])
  })
  test('every command the engine names has an icon of its own, and none is the globe', async () => {
    const { readFileSync } = await import('node:fs')
    const engine = readFileSync(
      new URL('../../../../src-tauri/linux/tauri-runtime-cef/src/menu.rs', import.meta.url),
      'utf8',
    )
    const named = [...engine.matchAll(/\(c"IDC_\w+", "([\w-]+)"\)/g)].map((one) => one[1] ?? '')
    expect(named.length).toBeGreaterThan(40)
    expect(named.filter((one) => !Object.hasOwn(PAGE_MARKS, one))).toEqual([])
    const Globe = (await import('lucide/dist/esm/icons/globe.mjs')).default
    expect(Object.values(PAGE_MARKS)).not.toContain(Globe)
    expect(Object.values(PAGE_MARKS)).not.toContain(pageMark(null, 'command'))
  })
  test('a new-tab row with nothing to open stays off', () => {
    const menu = { ...said, link: null, image: null }
    const rows = menuRows(menu, () => undefined, { open: () => undefined, mark: pageMark })
    expect(rows.slice(0, 2).map((one) => one !== DIVIDER && one.disabled)).toEqual([true, true])
  })
  const doneBeforeAnswered = async (menu: MenuAsked) => {
    holding = true
    let done = false
    const showing = asked.showMenu(menu).then(() => (done = true))
    await vi.waitFor(() => expect(calls.map((one) => one.command)).toContain('web_menu_pick'))
    await settle()
    const early = done
    answer()
    await showing
    return early
  }
  test('with no page placed to show it over is dismissed, and showing it is done once the page has its answer', async () => {
    const menu = { ...said, tab: 'nowhere' }
    expect(await doneBeforeAnswered(menu)).toBe(false)
    expect(calls).toEqual([{ command: 'web_menu_pick', args: { id: 7, command: null } }])
  })
  test('with no row to show is dismissed, and showing it is done once the page has its answer', async () => {
    const pane = { x: 0, y: 0, width: 800, height: 600 }
    const as = { pane, visible: true, takes: true, away: false, frame: null, cut: null }
    pages.act('under', pages.of('under'), { to: 'send', as })
    const menu = { ...said, tab: 'under', items: [] }
    expect(await doneBeforeAnswered(menu)).toBe(false)
    expect(calls).toEqual([{ command: 'web_menu_pick', args: { id: 7, command: null } }])
  })
  test('is dismissed by the one asked right after it, before it was drawn', async () => {
    const pane = { x: 0, y: 0, width: 800, height: 600 }
    const as = { pane, visible: true, takes: true, away: false, frame: null, cut: null }
    pages.act('under', pages.of('under'), { to: 'send', as })
    const first = { ...said, tab: 'under' }
    await Promise.all([asked.showMenu(first), asked.showMenu({ ...first, id: 8 })])
    await vi.waitFor(() => expect(calls).toEqual([{ command: 'web_menu_pick', args: { id: 7, command: null } }]))
  })
})
describe('a page’s alert, confirm and prompt', () => {
  const base = {
    tab: 't',
    id: 3,
    message: 'Sure?',
    default: null,
    origin: 'https://example.com',
    reload: false,
    front: false,
  }
  test('waits in its tab and is answered once', async () => {
    const confirm = { ...base, kind: 'confirm' }
    asked.heardDialog(confirm)
    expect(asked.dialogOf('t')).toEqual(confirm)
    expect(asked.dialogOf('other')).toBeNull()
    asked.answerDialog(confirm, false)
    expect(asked.dialogOf('t')).toBeNull()
    await settle()
    expect(calls).toEqual([{ command: 'web_dialog_answer', args: { id: 3, ok: false, text: null } }])
  })
  test('a prompt hands back what was typed, an alert is always fine', async () => {
    const prompt = { ...base, id: 4, kind: 'prompt', default: 'Ada' }
    const alert = { ...base, id: 5, kind: 'alert' }
    asked.answerDialog(prompt, true, 'Grace')
    asked.answerDialog(alert, false)
    await vi.waitFor(() =>
      expect(calls.map((one) => one.args)).toEqual([
        { id: 4, ok: true, text: 'Grace' },
        { id: 5, ok: true, text: null },
      ]),
    )
  })
  test('a sign-in hands back the user name and password, or nothing when cancelled', async () => {
    const signIn = { ...base, id: 7, kind: 'sign-in', message: 'Staff' }
    const again = { ...base, id: 8, kind: 'sign-in' }
    asked.answerDialog(signIn, true, 'secret', 'ada')
    asked.answerDialog(again, false, 'secret', 'ada')
    await vi.waitFor(() =>
      expect(calls.map((one) => one.args)).toEqual([
        { id: 7, ok: true, text: 'secret', user: 'ada' },
        { id: 8, ok: false, text: null },
      ]),
    )
  })
  test('goes when the page says so, unanswered', async () => {
    const one = { ...base, id: 6, kind: 'beforeunload' }
    asked.heardDialog(one)
    asked.dialogGone('t', 6)
    expect(asked.dialogOf('t')).toBeNull()
    await settle()
    expect(calls).toEqual([])
  })
})
describe('a page asking for a permission', () => {
  const site = 'https://meet.example.com'
  test('is answered at once when the site was answered before, and asked otherwise', async () => {
    grants.remember(siteOf(site), 'camera', 'allow')
    const camera = { tab: 't', id: 1, origin: site, asks: ['camera' as const] }
    const both = { tab: 't', id: 2, origin: site, asks: ['camera' as const, 'microphone' as const] }
    asked.heardPermission(camera)
    await settle()
    expect(calls).toEqual([{ command: 'web_permission_answer', args: { id: 1, allow: true } }])
    calls.length = 0
    asked.heardPermission(both)
    expect(asked.permissionOf('t')).toEqual(both)
    await settle()
    expect(calls).toEqual([])
    asked.answerPermission(both, true)
    await settle()
    expect(calls).toEqual([{ command: 'web_permission_answer', args: { id: 2, allow: true } }])
    expect(grants.said(siteOf(site), 'microphone')).toBe('allow')
  })
  test('one blocked before blocks the whole ask, unasked', async () => {
    grants.remember(siteOf('https://cam.example.com'), 'microphone', 'block')
    const one = { tab: 't', id: 9, origin: 'https://cam.example.com', asks: ['camera' as const, 'microphone' as const] }
    asked.heardPermission(one)
    expect(asked.permissionOf('t')).toBeNull()
    await settle()
    expect(calls).toEqual([{ command: 'web_permission_answer', args: { id: 9, allow: false } }])
  })
})
test('the window takes over what it shows of a page, and listens for each, but a page’s select keeps the engine’s own list', async () => {
  const { hearAsks } = await import('./asked.svelte')
  const heard: string[] = []
  let tell: ((said: never) => void) | null = null
  await hearAsks((name, then) => {
    heard.push(name)
    if (name === 'orden://web-permission') tell = then
    return Promise.resolve(() => undefined)
  })
  expect(heard).toEqual([
    'orden://web-menu',
    'orden://web-dialog',
    'orden://web-dialog-gone',
    'orden://web-permission',
    'orden://web-permission-gone',
  ])
  const known = { tab: 'odd', id: 12, origin: 'https://odd.example.com' }
  ;(tell as ((said: object) => void) | null)?.({ ...known, asks: ['camera', 'nonsense'] })
  expect(asked.permissionOf('odd')).toEqual({ ...known, asks: ['camera'] })
  expect(calls.at(-1)).toEqual({ command: 'web_page_ui', args: { kinds: ['menu', 'dialog', 'permission'] } })
})

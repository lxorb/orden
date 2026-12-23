import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { settle } from '../../../../test/effects/settle'

vi.stubGlobal('localStorage', memoryStorage())
const calls: { command: string; args: Record<string, unknown> }[] = []
let took = 0
let holding = false
let answer = (): void => undefined
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command === 'take_keyboard') took += 1
    else calls.push({ command, args })
    if (holding && command === 'web_menu_pick') return new Promise((done) => (answer = () => done(undefined)))
    return Promise.resolve(undefined)
  },
}))
const { DIVIDER } = await import('../../ui-kit/src/api')
const { asked, menuRows, readDialog, readMenu, readPermission } = await import('./asked.svelte')
const { PAGE_MARKS, pageMark } = await import('./page-marks')
const { grants, siteOf } = await import('./permissions.svelte')
const { pages } = await import('./api')
beforeEach(() => {
  calls.length = 0
  holding = false
})
describe('a page’s context menu', () => {
  const said = {
    tab: 't',
    id: 7,
    x: 10,
    y: 20,
    zoom: 1.2,
    link: 'https://example.com/next',
    image: 'https://example.com/a.png',
    media: 'image',
    selection: '',
    editable: false,
    keys: true,
    misspelled: null,
    suggestions: [],
    items: [
      { command: 98, label: 'Open link in new tab', kind: 'command', enabled: true, checked: false, does: 'open-link' },
      {
        command: 99,
        label: 'Open image in new tab',
        kind: 'command',
        enabled: true,
        checked: false,
        does: 'open-image',
      },
      { command: 100, label: 'Copy image', kind: 'command', enabled: true, checked: false, name: 'copy-image' },
      { command: -1, label: '', kind: 'separator', enabled: true, checked: false },
      { command: 101, label: 'Spell check', kind: 'check', enabled: false, checked: true },
      {
        command: 102,
        label: 'Writing direction',
        kind: 'submenu',
        enabled: true,
        checked: false,
        items: [{ command: 103, label: 'Left to right', kind: 'radio', enabled: true, checked: true }],
      },
    ],
  }
  test('is read whole, and nothing that is not one', () => {
    expect(readMenu(said)?.items.map((one) => one.kind)).toEqual([
      'command',
      'command',
      'command',
      'separator',
      'check',
      'submenu',
    ])
    expect(readMenu(said)?.items.map((one) => one.does)).toEqual(['open-link', 'open-image', null, null, null, null])
    expect([readMenu(said)?.keys, readMenu({ ...said, keys: undefined })?.keys]).toEqual([true, false])
    expect(readMenu({ ...said, id: 'x' })).toBeNull()
    expect(readMenu({ ...said, items: [{ command: 1, kind: 'dance' }] })?.items).toEqual([])
  })
  test('shows its rows as Orden’s in Chromium’s order: a new tab opens in Orden, any other row picks its command', async () => {
    const menu = readMenu(said)
    if (!menu) throw new Error('no menu')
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
    const menu = readMenu(said)
    if (!menu) throw new Error('no menu')
    expect(menu.items.map((one) => one.name)).toEqual([null, null, 'copy-image', null, null, null])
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
    const menu = readMenu({ ...said, link: null, image: null })
    if (!menu) throw new Error('no menu')
    const rows = menuRows(menu, () => undefined, { open: () => undefined, mark: pageMark })
    expect(rows.slice(0, 2).map((one) => one !== DIVIDER && one.disabled)).toEqual([true, true])
  })
  const doneBeforeAnswered = async (menu: NonNullable<ReturnType<typeof readMenu>>) => {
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
    const menu = readMenu({ ...said, tab: 'nowhere' })
    if (!menu) throw new Error('no menu')
    expect(await doneBeforeAnswered(menu)).toBe(false)
    expect(calls).toEqual([{ command: 'web_menu_pick', args: { tab: 'nowhere', id: 7, command: null } }])
  })
  test('with no row to show is dismissed, and showing it is done once the page has its answer', async () => {
    const pane = { x: 0, y: 0, width: 800, height: 600 }
    pages.of('under').sent = { pane, visible: true, away: false, frame: null, cut: null }
    const menu = readMenu({ ...said, tab: 'under', items: [] })
    if (!menu) throw new Error('no menu')
    expect(await doneBeforeAnswered(menu)).toBe(false)
    expect(calls).toEqual([{ command: 'web_menu_pick', args: { tab: 'under', id: 7, command: null } }])
  })
  test('is dismissed by the one asked right after it, before it was drawn', async () => {
    const pane = { x: 0, y: 0, width: 800, height: 600 }
    pages.of('under').sent = { pane, visible: true, away: false, frame: null, cut: null }
    const first = readMenu({ ...said, tab: 'under' })
    if (!first) throw new Error('no menu')
    await Promise.all([asked.showMenu(first), asked.showMenu({ ...first, id: 8 })])
    expect(calls).toEqual([{ command: 'web_menu_pick', args: { tab: 'under', id: 7, command: null } }])
  })
})
describe('a page’s alert, confirm and prompt', () => {
  const base = { tab: 't', id: 3, message: 'Sure?', default: null, origin: 'https://example.com', reload: false }
  test('waits in its tab and is answered once', async () => {
    const confirm = readDialog({ ...base, kind: 'confirm' })
    if (!confirm) throw new Error('no dialog')
    asked.heardDialog(confirm)
    expect(asked.dialogOf('t')).toEqual(confirm)
    expect(asked.dialogOf('other')).toBeNull()
    asked.answerDialog(confirm, false)
    expect(asked.dialogOf('t')).toBeNull()
    await settle()
    expect(calls).toEqual([{ command: 'web_dialog_answer', args: { tab: 't', id: 3, ok: false, text: null } }])
  })
  test('a prompt hands back what was typed, an alert is always fine', async () => {
    const prompt = readDialog({ ...base, id: 4, kind: 'prompt', default: 'Ada' })
    const alert = readDialog({ ...base, id: 5, kind: 'alert' })
    if (!prompt || !alert) throw new Error('no dialog')
    asked.answerDialog(prompt, true, 'Grace')
    asked.answerDialog(alert, false)
    await vi.waitFor(() =>
      expect(calls.map((one) => one.args)).toEqual([
        { tab: 't', id: 4, ok: true, text: 'Grace' },
        { tab: 't', id: 5, ok: true, text: null },
      ]),
    )
  })
  test('a sign-in hands back the user name and password, or nothing when cancelled', async () => {
    const signIn = readDialog({ ...base, id: 7, kind: 'sign-in', message: 'Staff' })
    const again = readDialog({ ...base, id: 8, kind: 'sign-in' })
    if (!signIn || !again) throw new Error('no dialog')
    asked.answerDialog(signIn, true, 'secret', 'ada')
    asked.answerDialog(again, false, 'secret', 'ada')
    await vi.waitFor(() =>
      expect(calls.map((one) => one.args)).toEqual([
        { tab: 't', id: 7, ok: true, text: 'secret', user: 'ada' },
        { tab: 't', id: 8, ok: false, text: null },
      ]),
    )
  })
  test('goes when the page says so, unanswered', async () => {
    const one = readDialog({ ...base, id: 6, kind: 'beforeunload' })
    if (!one) throw new Error('no dialog')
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
    const camera = readPermission({ tab: 't', id: 1, origin: site, asks: ['camera'] })
    const both = readPermission({ tab: 't', id: 2, origin: site, asks: ['camera', 'microphone', 'nonsense'] })
    if (!camera || !both) throw new Error('no ask')
    asked.heardPermission(camera)
    await settle()
    expect(calls).toEqual([{ command: 'web_permission_answer', args: { tab: 't', id: 1, allow: true } }])
    calls.length = 0
    asked.heardPermission(both)
    expect(both.asks).toEqual(['camera', 'microphone'])
    expect(asked.permissionOf('t')).toEqual(both)
    await settle()
    expect(calls).toEqual([])
    asked.answerPermission(both, true)
    await settle()
    expect(calls).toEqual([{ command: 'web_permission_answer', args: { tab: 't', id: 2, allow: true } }])
    expect(grants.said(siteOf(site), 'microphone')).toBe('allow')
  })
  test('one blocked before blocks the whole ask, unasked', async () => {
    grants.remember(siteOf('https://cam.example.com'), 'microphone', 'block')
    const one = readPermission({ tab: 't', id: 9, origin: 'https://cam.example.com', asks: ['camera', 'microphone'] })
    if (!one) throw new Error('no ask')
    asked.heardPermission(one)
    expect(asked.permissionOf('t')).toBeNull()
    await settle()
    expect(calls).toEqual([{ command: 'web_permission_answer', args: { tab: 't', id: 9, allow: false } }])
  })
})
test('the window takes over what it shows of a page, and listens for each, but a page’s select keeps the engine’s own list', async () => {
  const { hearAsks } = await import('./asked.svelte')
  const heard: string[] = []
  await hearAsks((name) => {
    heard.push(name)
    return Promise.resolve(() => undefined)
  })
  expect(heard).toEqual([
    'orden://web-menu',
    'orden://web-dialog',
    'orden://web-dialog-gone',
    'orden://web-permission',
    'orden://web-permission-gone',
  ])
  expect(calls.at(-1)).toEqual({ command: 'web_page_ui', args: { kinds: ['menu', 'dialog', 'permission'] } })
})
test('a page asking for a sheet hands the keyboard to the app, so Escape is Orden’s', async () => {
  took = 0
  const dialog = readDialog({
    tab: 't',
    id: 40,
    kind: 'alert',
    message: 'Hi',
    default: null,
    origin: null,
    reload: false,
  })
  if (!dialog) throw new Error('nothing asked')
  asked.heardDialog(dialog)
  await vi.waitFor(() => expect(took).toBe(1))
  asked.dialogGone('t', 40)
})

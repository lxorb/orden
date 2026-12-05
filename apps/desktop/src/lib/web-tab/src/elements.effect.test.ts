import { afterEach, describe, expect, test, vi } from 'vitest'

const shellAsked: { command: string; said: object }[] = []
vi.stubGlobal('ordenShell', {
  web: (command: string, said: object) => {
    shellAsked.push({ command, said })
    return Promise.resolve(command === 'answer' ? true : [['https://a.test/', 'https://a.test/b'], 1])
  },
  heard: (then: (event: string, payload: unknown) => void) => {
    shellSays = then
  },
})
let shellSays: (event: string, payload: unknown) => void = () => undefined
const { answer, failureOf, hear, heardFromShell, hold, partitionOf, take, viewOf } = await import('./elements')
const { internal } = await import('../../platform/src/tauri')
const { elsewhere } = await import('../../windows/src/api')
let attached = 0
const urls = new WeakMap<Element, string>()
const fake = {
  getURL(this: Element) {
    return urls.get(this) ?? ''
  },
  getTitle: () => 'A title',
  isLoading: () => false,
  canGoBack: () => true,
  canGoForward: () => false,
  getWebContentsId: () => 7,
  executeJavaScript: (code: string) => Promise.resolve(code.includes('scroll') ? [0, 240] : null),
  loadURL(this: Element, to: string) {
    urls.set(this, to)
    return Promise.resolve()
  },
  setZoomFactor: vi.fn(),
  goToOffset: vi.fn(),
  reload: vi.fn(),
  findInPage: vi.fn(),
  stopFindInPage: vi.fn(),
  setAudioMuted: vi.fn(),
  isAudioMuted: () => true,
  copy: vi.fn(),
  inspectElement: vi.fn(),
}
Object.assign(HTMLUnknownElement.prototype, fake)
new MutationObserver((changes) => {
  for (const change of changes)
    for (const one of change.addedNodes) {
      if (!(one instanceof Element) || one.localName !== 'webview') continue
      attached++
      urls.set(one, one.getAttribute('src') ?? '')
      one.dispatchEvent(new Event('dom-ready'))
    }
}).observe(document.body, { childList: true, subtree: true })
const made = (name: string) => document.body.appendChild(document.createElement(name))
const OPEN = {
  tab: 't1',
  url: 'https://a.test/',
  pane: { x: 0, y: 0, width: 10, height: 10 },
  profile: { store: 'note one', private: false, pass: false },
  revived: { place: { x: 0, y: 120 }, trail: [], at: 0 },
}
afterEach(async () => {
  await answer('web_close', { tab: 't1', keep: false })
  await vi.waitFor(() => {
    expect(viewOf('t1')?.isConnected ?? false).toBe(false)
  })
  document.body.replaceChildren()
})
describe('a web tab in the Electron build', () => {
  test('reads net errors as the CEF build does', () => {
    expect(failureOf(-3)).toBe(null)
    expect(failureOf(-106)).toBe('offline')
    expect(failureOf(-105)).toBe('unknown')
    expect(failureOf(-118)).toBe('slow')
    expect(failureOf(-102)).toBe('unreachable')
    expect(failureOf(-202)).toBe('certificate')
    expect(failureOf(-20)).toBe('blocked')
    expect(failureOf(-310)).toBe('other')
  })
  test('keeps each web data store and private pages apart', () => {
    expect(partitionOf({ store: null, private: false })).toBe('persist:web')
    expect(partitionOf({ store: 'note one/x', private: false })).toBe('persist:web-note_one_x')
    expect(partitionOf({ store: 'a', private: true })).toBe('web-private')
  })
  test('takes the web commands and events of this window, and no others', async () => {
    take()
    expect(internal.web).toBe(answer)
    expect(elsewhere.hear).toBe(hear)
    await expect(answer('web_shot', { tab: 't9' })).resolves.toBe(null)
    await expect(answer('web_cut', {})).rejects.toThrow('the Electron build has no web_cut yet')
    const keys = [{ key: 'f', code: 'KeyF', ctrl: true, shift: false, alt: false, meta: false }]
    await answer('web_keys_app', { keys })
    expect(shellAsked.at(-1)).toMatchObject({ command: 'keys', said: { keys: expect.arrayContaining(keys) } })
    const pressed: unknown[] = []
    const stop = await hear('orden://web-key', (said) => pressed.push(said.payload))
    shellSays('orden://web-key', { key: 'f', code: 'KeyF', ctrl: true, down: true })
    expect(pressed).toEqual([{ key: 'f', code: 'KeyF', ctrl: true, down: true }])
    stop()
    internal.web = null
    elsewhere.hear = null
  })
  test("lies in the window's one layer over its hole, on its own web data, and tells the strip where it is", async () => {
    const hole = made('div')
    vi.spyOn(hole, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 300, 200))
    const release = hold('t1', hole)
    const heard: unknown[] = []
    const stop = await hear('orden://web-tab', (said) => heard.push(said.payload))
    await answer('web_open', OPEN)
    const view = viewOf('t1')
    expect(view?.parentElement?.dataset.webLayer).toBe('')
    expect(view?.style.left).toBe('10px')
    expect(view?.style.width).toBe('300px')
    expect(view?.style.visibility).toBe('')
    expect(view?.getAttribute('partition')).toBe('persist:web-note_one')
    view?.dispatchEvent(new Event('page-title-updated'))
    expect(heard).toEqual([
      { tab: 't1', url: 'https://a.test/', title: 'A title', back: true, forward: false, loading: false },
    ])
    stop()
    release()
  })
  test('goes back, zooms and reads its trail through the shell', async () => {
    const hole = made('div')
    hold('t1', hole)
    await answer('web_open', OPEN)
    await answer('web_step', { tab: 't1', step: 'back', by: 2 })
    await answer('web_zoom', { tab: 't1', factor: 1.25 })
    expect(fake.goToOffset).toHaveBeenCalledWith(-2)
    expect(fake.setZoomFactor).toHaveBeenCalledWith(1.25)
    await expect(answer('web_trail', { tab: 't1' })).resolves.toEqual([['https://a.test/', 'https://a.test/b'], 1])
    expect(shellAsked.at(-1)).toEqual({ command: 'trail', said: { contents: 7 } })
    await expect(answer('web_look', { tab: 't1' })).resolves.toMatchObject({ url: 'https://a.test/', y: 240, at: 1 })
  })
  test('moved to another pane, follows it without loading again, and hides with no hole', async () => {
    const one = made('div')
    const other = made('div')
    vi.spyOn(one, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 200))
    vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(new DOMRect(400, 0, 300, 200))
    const leave = hold('t1', one)
    await answer('web_open', OPEN)
    const view = viewOf('t1')
    const layer = view?.parentElement
    const before = attached
    const leaveOther = hold('t1', other)
    leave()
    expect(view?.parentElement).toBe(layer)
    expect(view?.style.left).toBe('400px')
    expect(attached).toBe(before)
    leaveOther()
    expect(view?.style.visibility).toBe('hidden')
    expect(view?.isConnected).toBe(true)
  })
  test('finds in the page and says what it found', async () => {
    hold('t1', made('div'))
    await answer('web_open', OPEN)
    const said: unknown[] = []
    const stop = await hear('orden://web-found', (one) => said.push(one.payload))
    await answer('web_find', { tab: 't1', term: 'word', look: 'fresh' })
    await answer('web_find', { tab: 't1', term: 'word', look: 'previous' })
    expect(fake.findInPage.mock.calls).toEqual([
      ['word', { forward: true, findNext: false }],
      ['word', { forward: false, findNext: true }],
    ])
    const found = new Event('found-in-page')
    Object.assign(found, { result: { matches: 4, activeMatchOrdinal: 2 } })
    viewOf('t1')?.dispatchEvent(found)
    expect(said).toEqual([{ tab: 't1', count: 4, at: 1 }])
    await answer('web_find_stop', { tab: 't1' })
    expect(fake.stopFindInPage).toHaveBeenCalledWith('clearSelection')
    stop()
  })
  test("shows the page's menu in the app, and does what was picked there once", async () => {
    hold('t1', made('div'))
    await answer('web_open', OPEN)
    const menus: { id: number; items: { command: number; name?: string }[] }[] = []
    const stop = await hear('orden://web-menu', (one) => menus.push(one.payload as (typeof menus)[number]))
    const asked = new Event('context-menu')
    Object.assign(asked, {
      params: {
        x: 5,
        y: 6,
        linkURL: '',
        srcURL: '',
        mediaType: 'none',
        isEditable: false,
        selectionText: 'words',
        misspelledWord: '',
        dictionarySuggestions: [],
        editFlags: {},
      },
    })
    viewOf('t1')?.dispatchEvent(asked)
    const [menu] = menus
    const copy = menu?.items.find((one) => one.name === 'copy')
    await answer('web_menu_pick', { tab: 't1', id: menu?.id, command: copy?.command })
    await answer('web_menu_pick', { tab: 't1', id: menu?.id, command: copy?.command })
    expect(fake.copy).toHaveBeenCalledTimes(1)
    stop()
  })
  test('mutes and says so', async () => {
    hold('t1', made('div'))
    await answer('web_open', OPEN)
    const said: unknown[] = []
    const stop = await hear('orden://web-page', (one) => said.push(one.payload))
    await answer('web_mute', { tab: 't1', muted: true })
    expect(fake.setAudioMuted).toHaveBeenCalledWith(true)
    expect(said).toEqual([{ tab: 't1', said: 'sound', playing: false, muted: true }])
    stop()
  })
  test("hands the shell's questions to its tab, and the answers back", async () => {
    hold('t1', made('div'))
    await answer('web_open', OPEN)
    const asked: unknown[] = []
    const stops = await Promise.all(
      ['orden://web-permission', 'orden://web-open'].map((name) => hear(name, (one) => asked.push(one.payload))),
    )
    heardFromShell('orden://web-asks-permission', { contents: 7, id: 3, origin: 'https://a.test', asks: ['location'] })
    heardFromShell('orden://web-asks-open', { contents: 7, url: 'https://a.test/new', behind: true })
    heardFromShell('orden://web-asks-permission', { contents: 99, id: 4, origin: 'https://b.test', asks: ['camera'] })
    expect(asked).toEqual([
      { tab: 't1', id: 3, origin: 'https://a.test', asks: ['location'] },
      { tab: 't1', url: 'https://a.test/new', behind: true },
    ])
    expect(shellAsked.at(-1)).toEqual({ command: 'answer', said: { id: 4, allow: false } })
    await answer('web_permission_answer', { tab: 't1', id: 3, allow: true })
    expect(shellAsked.at(-1)).toEqual({ command: 'answer', said: { id: 3, allow: true } })
    await answer('web_dialog_answer', { tab: 't1', id: 5, ok: false, text: null })
    expect(shellAsked.at(-1)).toEqual({ command: 'answer', said: { id: 5, allow: false, text: '' } })
    await answer('web_dialog_answer', { tab: 't1', id: 6, ok: true, text: 'lovelace', user: 'ada' })
    expect(shellAsked.at(-1)).toEqual({
      command: 'answer',
      said: { id: 6, allow: true, text: 'lovelace', user: 'ada' },
    })
    for (const stop of stops) stop()
  })
  test("tells the shell a page's parts once the page can be named, even when asked before it is ready", async () => {
    hold('t1', made('div'))
    await answer('web_open', { ...OPEN, profile: { ...OPEN.profile, pass: true } })
    const ready = (HTMLUnknownElement.prototype as unknown as { getWebContentsId: () => number }).getWebContentsId
    Object.assign(HTMLUnknownElement.prototype, {
      getWebContentsId: () => {
        throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted')
      },
    })
    heardFromShell('orden://web-asks-parts', { contents: 7, id: 21 })
    expect(shellAsked.some(({ said }) => (said as { id?: number }).id === 21)).toBe(false)
    Object.assign(HTMLUnknownElement.prototype, { getWebContentsId: ready })
    await vi.waitFor(() => {
      expect(shellAsked.find(({ said }) => (said as { id?: number }).id === 21)?.said).toMatchObject({
        id: 21,
        allow: true,
      })
    })
  })
  test("hands on a page's question asked before the page can be named, once it can", async () => {
    hold('t1', made('div'))
    await answer('web_open', OPEN)
    const asked: unknown[] = []
    const stop = await hear('orden://web-dialog', (one) => asked.push(one.payload))
    const ready = (HTMLUnknownElement.prototype as unknown as { getWebContentsId: () => number }).getWebContentsId
    Object.assign(HTMLUnknownElement.prototype, {
      getWebContentsId: () => {
        throw new Error('The WebView must be attached to the DOM and the dom-ready event emitted')
      },
    })
    const sign = { kind: 'sign-in', message: 'drive', default: null, origin: 'http://a.test', reload: false }
    heardFromShell('orden://web-asks-dialog', { contents: 7, id: 31, ...sign })
    expect(asked).toEqual([])
    expect(shellAsked.some(({ said }) => (said as { id?: number }).id === 31)).toBe(false)
    Object.assign(HTMLUnknownElement.prototype, { getWebContentsId: ready })
    await vi.waitFor(() => {
      expect(asked).toEqual([{ tab: 't1', id: 31, ...sign }])
    })
    stop()
  })
  test('asks before a page is left, and on leave does again what was stopped', async () => {
    hold('t1', made('div'))
    await answer('web_open', OPEN)
    const asked: unknown[] = []
    const stops = await Promise.all(
      ['orden://web-dialog', 'orden://web-blocked'].map((name) => hear(name, (one) => asked.push(one.payload))),
    )
    const unload = { contents: 7, kind: 'beforeunload', message: '', default: null, origin: 'https://a.test' }
    fake.reload.mockClear()
    await answer('web_step', { tab: 't1', step: 'reload' })
    heardFromShell('orden://web-asks-dialog', { ...unload, id: 8, reload: false, going: null })
    await answer('web_dialog_answer', { tab: 't1', id: 8, ok: true, text: null })
    expect(fake.reload).toHaveBeenCalledTimes(2)
    heardFromShell('orden://web-asks-dialog', { ...unload, id: 9, reload: false, going: { url: 'https://a.test/c' } })
    await answer('web_dialog_answer', { tab: 't1', id: 9, ok: false, text: null })
    expect(viewOf('t1')?.getURL()).toBe('https://a.test/')
    heardFromShell('orden://web-asks-dialog', { ...unload, id: 10, reload: false, going: { url: 'https://a.test/c' } })
    await answer('web_dialog_answer', { tab: 't1', id: 10, ok: true, text: null })
    expect(viewOf('t1')?.getURL()).toBe('https://a.test/c')
    heardFromShell('orden://web-asks-blocked', { contents: 7, url: 'https://a.test/pop', behind: false })
    expect(asked).toEqual([
      { tab: 't1', ...unload, contents: undefined, id: 8, reload: true },
      { tab: 't1', ...unload, contents: undefined, id: 9, reload: false },
      { tab: 't1', ...unload, contents: undefined, id: 10, reload: false },
      { tab: 't1', url: 'https://a.test/pop', behind: false },
    ])
    for (const stop of stops) stop()
  })
  test('closed, is gone from the page', async () => {
    const hole = made('div')
    hold('t1', hole)
    await answer('web_open', OPEN)
    await answer('web_close', { tab: 't1', keep: true })
    await vi.waitFor(() => {
      expect(hole.querySelector('webview')).toBe(null)
    })
    expect(viewOf('t1')).toBe(null)
  })
})

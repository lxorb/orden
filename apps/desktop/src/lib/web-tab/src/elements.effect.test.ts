import { afterEach, describe, expect, test, vi } from 'vitest'

const shellAsked: { command: string; said: object }[] = []
vi.stubGlobal('ordenShell', {
  web: (command: string, said: object) => {
    shellAsked.push({ command, said })
    return Promise.resolve([['https://a.test/', 'https://a.test/b'], 1])
  },
  heard: (then: (event: string, payload: unknown) => void) => {
    shellSays = then
  },
})
let shellSays: (event: string, payload: unknown) => void = () => undefined
const { answer, failureOf, hear, hold, partitionOf, take, viewOf } = await import('./elements')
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
  test('is an element in its hole, on its own web data, and tells the strip where it is', async () => {
    const hole = made('div')
    const release = hold('t1', hole)
    const heard: unknown[] = []
    const stop = await hear('orden://web-tab', (said) => heard.push(said.payload))
    await answer('web_open', OPEN)
    const view = viewOf('t1')
    await vi.waitFor(() => {
      expect(view?.parentElement).toBe(hole)
    })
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
  test('moved to another pane, opens again where it was', async () => {
    const one = made('div')
    const other = made('div')
    const leave = hold('t1', one)
    await answer('web_open', OPEN)
    const view = viewOf('t1')
    await vi.waitFor(() => {
      expect(view?.parentElement).toBe(one)
    })
    await view?.loadURL('https://a.test/later')
    const before = attached
    hold('t1', other)
    leave()
    await vi.waitFor(() => {
      expect(view?.parentElement).toBe(other)
    })
    expect(view?.getAttribute('src')).toBe('https://a.test/later')
    expect(attached).toBe(before + 1)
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

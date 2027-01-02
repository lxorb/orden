import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { describe, expect, test } from 'vitest'

const source = readFileSync(new URL('../../../../src-tauri/crates/web/src/web_opens.rs', import.meta.url), 'utf8')
const script = /pub const SCRIPT: &str = r"([\s\S]*?)";/.exec(source)?.[1] ?? ''
type Listening = 'bare' | 'stops' | 'takes'
function running(
  html: string,
  { mac = false, active, url }: { mac?: boolean; active?: boolean | undefined; url?: string } = {},
) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url })
  const asked: string[] = []
  const inside = dom.window as unknown as Window & typeof globalThis
  if (active !== undefined) Object.defineProperty(inside.navigator, 'userActivation', { value: { isActive: active } })
  Object.assign(inside, {
    ordenAsked: (said: string) => asked.push((JSON.parse(said) as [string, string])[1]),
  })
  inside.eval(
    script.replaceAll('!event.isTrusted', 'false').replaceAll('/Mac/.test(navigator.platform)', mac ? 'true' : 'false'),
  )
  return { asked, inside }
}
function page(listening: Listening, mac = false) {
  const { asked, inside } = running('<input id="field">', { mac })
  const field = inside.document.getElementById('field') as HTMLInputElement
  for (const type of ['keydown', 'keyup']) {
    field.addEventListener(type, (event) => {
      if (listening !== 'bare') event.stopPropagation()
      if (listening === 'takes') event.preventDefault()
    })
  }
  const press = (type: 'keydown' | 'keyup', init: KeyboardEventInit & { keyCode?: number }) =>
    field.dispatchEvent(new inside.KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }))
  const settled = () => new Promise((done) => inside.setTimeout(done, 5))
  return { asked, press, settled }
}
async function pressedWithCtrl(listening: Listening, keyCode: number, shiftKey = false) {
  const { asked, press, settled } = page(listening)
  press('keydown', { key: 'x', keyCode, ctrlKey: true, shiftKey })
  await settled()
  return asked
}
async function twice(listening: Listening, key = 'Shift', held: KeyboardEventInit = { shiftKey: true }) {
  const { asked, press, settled } = page(listening)
  for (let tap = 0; tap < 2; tap++) {
    press('keydown', { key, ...held })
    press('keyup', { key })
  }
  await settled()
  return asked
}
async function pressedFor(
  mac: boolean,
  keyCode: number,
  held: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
) {
  const { asked, press, settled } = page('bare', mac)
  press('keydown', { key: 'x', keyCode, ...held })
  await settled()
  return asked
}
describe('the find, address and size keys in a page', () => {
  test('answer Cmd on a Mac', async () => {
    expect(await pressedFor(true, 70, { metaKey: true })).toEqual(['orden-find'])
    expect(await pressedFor(true, 76, { metaKey: true })).toEqual(['orden-address'])
    expect(await pressedFor(true, 48, { metaKey: true })).toEqual(['orden-actual-size'])
    expect(await pressedFor(true, 71, { metaKey: true })).toEqual(['orden-find-next'])
    expect(await pressedFor(true, 71, { metaKey: true, shiftKey: true })).toEqual(['orden-find-previous'])
  })
  test('leave Ctrl+F to the page on a Mac', async () => {
    expect(await pressedFor(true, 70, { ctrlKey: true })).toEqual([])
  })
  test('answer Ctrl and leave Cmd alone elsewhere', async () => {
    expect(await pressedFor(false, 70, { ctrlKey: true })).toEqual(['orden-find'])
    expect(await pressedFor(false, 70, { metaKey: true })).toEqual([])
  })
})
describe('a modifier twice in a page', () => {
  test.each([
    ['Control', { ctrlKey: true }, 'orden-twice-ctrl'],
    ['Alt', { altKey: true }, 'orden-twice-alt'],
    ['Meta', { metaKey: true }, 'orden-twice-meta'],
  ])('asks for what is on it: %s', async (key, held, asks) => {
    expect(await twice('bare', key, held)).toEqual([asks])
  })
  test('asks once when nothing in the page heard it', async () => {
    expect(await twice('bare')).toEqual(['orden-twice-shift'])
  })
  test('asks once when a field keeps it from the page', async () => {
    expect(await twice('stops')).toEqual(['orden-twice-shift'])
  })
  test("is the page's when it takes it", async () => {
    expect(await twice('takes')).toEqual([])
  })
})
describe('a key a field in the page heard', () => {
  test.each([
    [70, 'orden-find'],
    [71, 'orden-find-next'],
    [48, 'orden-actual-size'],
    [76, 'orden-address'],
  ])('%i asks %s where it only kept it from the page, and not where it took it', async (code, name) => {
    expect(await pressedWithCtrl('stops', code)).toEqual([name])
    expect(await pressedWithCtrl('takes', code)).toEqual([])
  })
  test("an Escape kept from the page closed something of the page's", async () => {
    const { asked, press, settled } = page('stops')
    press('keydown', { key: 'Escape', keyCode: 27 })
    await settled()
    expect(asked).toEqual([])
  })
  test("leaves the app's own keys to the table every page hands over", async () => {
    for (const code of [66, 68, 72, 75, 32, 46]) {
      expect(await pressedWithCtrl('bare', code)).toEqual([])
      expect(await pressedWithCtrl('bare', code, true)).toEqual([])
    }
  })
})
describe('a press on a link', () => {
  test.each<[string, MouseEventInit, string[]]>([
    ['auxclick', { button: 1 }, ['orden-behind']],
    ['auxclick', { button: 1, shiftKey: true }, ['orden-front']],
    ['auxclick', { button: 2 }, []],
    ['click', { ctrlKey: true }, ['orden-behind']],
    ['click', { shiftKey: true }, ['orden-front']],
    ['click', { ctrlKey: true, altKey: true }, []],
    ['click', {}, []],
  ])('%s with %o asks %o', (type, held, names) => {
    const { asked, inside } = running('<a href="https://a.example/"><b>a link</b></a>')
    const link = inside.document.querySelector('b')
    link?.dispatchEvent(new inside.MouseEvent(type, { bubbles: true, cancelable: true, ...held }))
    expect(asked).toEqual(names)
  })
})
describe("a store's button", () => {
  function pressed(url: string, button: string) {
    const { asked, inside } = running(button, { url })
    const one = inside.document.querySelector('button')
    if (one) one.innerText = one.textContent
    one?.addEventListener('click', () => asked.push("the store's own"))
    one?.click()
    return asked
  }
  const add = '<button>Add to Chrome</button>'
  test("asks for Orden's install in place of the store's own", () => {
    expect(pressed('https://chromewebstore.google.com/detail/a/b', add)).toEqual(['orden-install-extension'])
    expect(
      pressed('https://microsoftedge.microsoft.com/addons/detail/a/b', '<button id="getOrRemoveButton-b">'),
    ).toEqual(['orden-install-extension'])
  })
  test('is left alone where it adds nothing, and on every other page', () => {
    for (const [url, button] of [
      ['https://chromewebstore.google.com/detail/a/b', '<button>Share</button>'],
      ['https://chromewebstore.google.com/category', add],
      ['https://a.example/detail/a/b', add],
    ] as const) {
      expect(pressed(url, button), url).toEqual(["the store's own"])
    }
  })
})
describe('a tab a page asks to open in front', () => {
  function opening(active?: boolean) {
    const { asked, inside } = running('<button id="press">', { active })
    const asks = (url: string) => inside.dispatchEvent(new inside.CustomEvent('orden-open-tab', { detail: url }))
    const happens = (type: string) =>
      inside.document.getElementById('press')?.dispatchEvent(new inside.MouseEvent(type, { bubbles: true }))
    const press = () => happens('pointerdown')
    return { asked, asks, press, happens }
  }
  test('is blocked when nobody pressed anything', () => {
    const { asked, asks } = opening()
    for (let one = 0; one < 3; one++) asks(`https://ads.example/${one}`)
    expect(asked).toEqual(['orden-popup-blocked', 'orden-popup-blocked', 'orden-popup-blocked'])
  })
  test('opens once for a press, and the next ask in that press is blocked', () => {
    const { asked, asks, press } = opening()
    press()
    asks('https://example.com/a')
    asks('https://ads.example/b')
    expect(asked).toEqual(['orden-front', 'orden-popup-blocked'])
  })
  test('opens once for a press however many of its events the page opens in', () => {
    const { asked, asks, press, happens } = opening()
    press()
    asks('https://example.com/a')
    for (const type of ['mousedown', 'pointerup', 'mouseup', 'click']) {
      happens(type)
      asks(`https://ads.example/${type}`)
    }
    expect(asked).toEqual(['orden-front', ...Array<string>(4).fill('orden-popup-blocked')])
  })
  test('opens once for a press in a frame inside the page, which only the activation tells of', () => {
    const { asked, asks } = opening(true)
    asks('https://example.com/a')
    asks('https://ads.example/b')
    expect(asked).toEqual(['orden-front', 'orden-popup-blocked'])
  })
  test('is blocked once the press is spent, whenever the page last heard one', () => {
    const { asked, asks, press } = opening(false)
    press()
    asks('https://ads.example/a')
    expect(asked).toEqual(['orden-popup-blocked'])
  })
})

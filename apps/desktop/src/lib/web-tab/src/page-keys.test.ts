import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { describe, expect, test } from 'vitest'

const source = readFileSync(new URL('../../../../src-tauri/crates/web/src/web_opens.rs', import.meta.url), 'utf8')
const script = /pub const SCRIPT: &str = r"([\s\S]*?)";/.exec(source)?.[1] ?? ''
type Listening = 'bare' | 'stops' | 'takes'
function page(listening: Listening, mac = false) {
  const dom = new JSDOM('<input id="field">', { runScripts: 'outside-only' })
  const asked: string[] = []
  const inside = dom.window as unknown as Window & typeof globalThis
  inside.open = (_url?: string | URL, name?: string) => {
    asked.push(name ?? '')
    return null
  }
  inside.eval(
    script.replaceAll('!event.isTrusted', 'false').replaceAll('/Mac/.test(navigator.platform)', mac ? 'true' : 'false'),
  )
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
async function shiftTwice(listening: Listening) {
  const { asked, press, settled } = page(listening)
  for (let tap = 0; tap < 2; tap++) {
    press('keydown', { key: 'Shift', shiftKey: true })
    press('keyup', { key: 'Shift' })
  }
  await settled()
  return asked
}
describe('Ctrl+Space in a page', () => {
  test('asks when nothing in the page heard it', async () => {
    expect(await pressedWithCtrl('bare', 32)).toEqual(['orden-ctrl-space'])
  })
  test('asks when a field keeps it from the page and leaves its default', async () => {
    expect(await pressedWithCtrl('stops', 32)).toEqual(['orden-ctrl-space'])
    expect(await pressedWithCtrl('stops', 32, true)).toEqual(['orden-ctrl-shift-space'])
  })
  test("is the page's when it takes it", async () => {
    expect(await pressedWithCtrl('takes', 32)).toEqual([])
  })
})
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
  test('keep Ctrl+Space on Ctrl on a Mac', async () => {
    expect(await pressedFor(true, 32, { ctrlKey: true })).toEqual(['orden-ctrl-space'])
    expect(await pressedFor(true, 32, { metaKey: true })).toEqual([])
  })
})
describe('Shift twice in a page', () => {
  test('asks once when nothing in the page heard it', async () => {
    expect(await shiftTwice('bare')).toEqual(['orden-twice-shift'])
  })
  test('asks once when a field keeps it from the page', async () => {
    expect(await shiftTwice('stops')).toEqual(['orden-twice-shift'])
  })
  test("is the page's when it takes it", async () => {
    expect(await shiftTwice('takes')).toEqual([])
  })
})
describe('the keys an engine or a page has its own use for', () => {
  test("Ctrl+F kept from the page is the engine's, whose own find opens", async () => {
    expect(await pressedWithCtrl('stops', 70)).toEqual([])
    expect(await pressedWithCtrl('bare', 70)).toEqual(['orden-find'])
  })
  test("Ctrl+0 kept from the page is the engine's", async () => {
    expect(await pressedWithCtrl('stops', 48)).toEqual([])
  })
  test("an Escape kept from the page closed something of the page's", async () => {
    const { asked, press, settled } = page('stops')
    press('keydown', { key: 'Escape', keyCode: 27 })
    await settled()
    expect(asked).toEqual([])
  })
})
describe('the same keys on the engine with no answer of its own', () => {
  const onChromium = /const STOPPED_ENGINE_KEYS: &str = "(.*?)";/.exec(source)?.[1] ?? ''
  test.each([
    [70, 'orden-find'],
    [71, 'orden-find-next'],
    [48, 'orden-actual-size'],
  ])('key %i kept from the page asks %s', async (code, name) => {
    expect(onChromium).not.toBe('')
    const dom = new JSDOM('<input id="field">', { runScripts: 'outside-only' })
    const asked: string[] = []
    const inside = dom.window as unknown as Window & typeof globalThis
    inside.open = (_url?: string | URL, called?: string) => {
      asked.push(called ?? '')
      return null
    }
    inside.eval(script.replaceAll('!event.isTrusted', 'false').replace(onChromium, '/^$/'))
    const field = inside.document.getElementById('field') as HTMLInputElement
    field.addEventListener('keydown', (event) => event.stopPropagation())
    const init: KeyboardEventInit & { keyCode: number } = {
      bubbles: true,
      cancelable: true,
      key: 'x',
      keyCode: code,
      ctrlKey: true,
    }
    field.dispatchEvent(new inside.KeyboardEvent('keydown', init))
    await new Promise((done) => inside.setTimeout(done, 5))
    expect(asked).toEqual([name])
  })
})
describe('the other chords, which only a preventDefault keeps', () => {
  test('Ctrl+K stays with a field on a Mac, where it deletes to the end of the line', () => {
    const dom = new JSDOM('', { runScripts: 'outside-only' })
    const inside = dom.window as unknown as Window & typeof globalThis
    Object.defineProperty(inside.navigator, 'platform', { value: 'MacIntel' })
    inside.eval(script.replaceAll('!event.isTrusted', 'false'))
    const init = { key: 'k', keyCode: 75, ctrlKey: true, bubbles: true, cancelable: true }
    expect(inside.document.body.dispatchEvent(new inside.KeyboardEvent('keydown', init))).toBe(true)
  })
  test.each([
    [68, false, 'orden-ctrl-d'],
    [68, true, 'orden-ctrl-shift-d'],
    [72, false, 'orden-ctrl-h'],
    [75, false, 'orden-ctrl-k'],
    [76, false, 'orden-address'],
  ])('key %i with Shift %s asks %s', async (code, shift, name) => {
    expect(await pressedWithCtrl('stops', code, shift)).toEqual([name])
    expect(await pressedWithCtrl('takes', code, shift)).toEqual([])
  })
})
describe('a tab a page asks to open in front', () => {
  function opening(active: boolean | null = null) {
    const dom = new JSDOM('<button id="press">', { runScripts: 'outside-only' })
    const asked: string[] = []
    const inside = dom.window as unknown as Window & typeof globalThis
    if (active !== null) Object.defineProperty(inside.navigator, 'userActivation', { value: { isActive: active } })
    inside.open = (_url?: string | URL, name?: string) => {
      asked.push(name ?? '')
      return null
    }
    inside.eval(script.replaceAll('!event.isTrusted', 'false'))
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

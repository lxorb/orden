import { afterEach, expect, test, vi } from 'vitest'
import { edgesOf, keysOf, startInsets, tintSystemBars } from './insets'

function phone(first: string) {
  const written: Record<string, string> = {}
  const system = { said: first, bars: [] as boolean[] }
  const style = { setProperty: (name: string, value: string) => (written[name] = value) }
  const window: Record<string, unknown> = {}
  vi.stubGlobal('document', { documentElement: { style } })
  vi.stubGlobal('window', window)
  const says = (text: string) => {
    system.said = text
    ;(window.__ordenInsets as () => void)()
  }
  return { written, system, says }
}
afterEach(() => vi.unstubAllGlobals())
test('the edges and the keyboard the activity measures are taken at start and whenever it says so', () => {
  const { written, system, says } = phone('{"top":24,"right":0,"bottom":48,"left":12,"keyboard":0,"height":844}')
  vi.stubGlobal('__ORDEN_SYSTEM__', { insets: () => system.said, bars: (dark: boolean) => void system.bars.push(dark) })
  const heights: [number, number][] = []
  startInsets(({ keyboard, height }) => void heights.push([keyboard, height]))
  expect(written).toEqual({
    '--inset-top': '24px',
    '--inset-right': '0px',
    '--inset-bottom': '48px',
    '--inset-left': '12px',
  })
  says('{"top":0,"right":48,"bottom":0,"left":48,"keyboard":291,"height":844}')
  says('{"top":0,"right":48,"bottom":0}')
  expect(written).toEqual({
    '--inset-top': '0px',
    '--inset-right': '48px',
    '--inset-bottom': '0px',
    '--inset-left': '48px',
  })
  expect(heights).toEqual([
    [0, 844],
    [291, 844],
    [0, 0],
  ])
  tintSystemBars(true)
  tintSystemBars(false)
  expect(system.bars).toEqual([true, false])
})
test('where there is no activity nothing is written', () => {
  const { written } = phone('')
  startInsets()
  tintSystemBars(true)
  expect(written).toEqual({})
})
test.each(['{"keyboard":-4}', '{"keyboard":"291px"}', 'null', ''])('no keyboard is read from %j', (text) => {
  expect(keysOf(text).keyboard).toBe(0)
})
test.each<[unknown, ...Parameters<typeof edgesOf>]>([
  [null, 'undefined'],
  [null, ''],
  [null, '{"top":24,"right":0,"bottom":48}'],
  [null, '{"top":"24px","right":0,"bottom":48,"left":0}'],
  [null, '{"top":-8,"right":0,"bottom":0,"left":0}'],
  [null, '[24,0,48,0]'],
  [null, 'null'],
])('%j from %j', (expected, ...args) => {
  expect(edgesOf(...args)).toBe(expected)
})

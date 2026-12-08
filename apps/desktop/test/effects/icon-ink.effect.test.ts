import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const inkIn = vi.fn<(src: string) => Promise<'dark' | 'light' | null | undefined>>()
vi.mock('../../src/lib/glyphs/src/ink', () => ({ inkIn }))
const MARK = 'data:image/png;base64,iVBORw0KGgo='
beforeEach(() => {
  vi.resetModules()
  inkIn.mockReset()
})
afterEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
})
async function drawn(src = MARK) {
  const { flushSync, mount } = await import('svelte')
  const { Icon } = await import('../../src/lib/glyphs/src/api')
  const { readIcon } = await import('../../src/lib/ui-kit/src/api')
  const target = document.createElement('div')
  document.body.append(target)
  mount(Icon, { target, props: { icon: readIcon(src) } })
  flushSync()
  return () => target.querySelector('img')?.dataset.ink
}
test('a picture is measured once, and the next start wears its ink in the first frame', async () => {
  inkIn.mockResolvedValue('dark')
  const first = await drawn()
  expect(first()).toBeUndefined()
  await vi.waitFor(() => expect(first()).toBe('dark'))
  expect((await drawn())()).toBe('dark')
  expect(inkIn).toHaveBeenCalledTimes(1)
  vi.resetModules()
  expect((await drawn())()).toBe('dark')
  expect(inkIn).toHaveBeenCalledTimes(1)
})
test('a picture fine as it is stays so and is not measured again, one that could not be read is', async () => {
  inkIn.mockResolvedValueOnce(null).mockResolvedValueOnce(undefined)
  const { inkOf } = await import('../../src/lib/glyphs/src/api')
  inkOf('a')
  await vi.waitFor(() => expect(localStorage.getItem('orden:inks')).not.toBeNull())
  inkOf('b')
  await vi.waitFor(() => expect(inkIn).toHaveBeenCalledTimes(2))
  vi.resetModules()
  const again = await import('../../src/lib/glyphs/src/api')
  expect(again.inkOf('a')).toBeUndefined()
  again.inkOf('b')
  await vi.waitFor(() => expect(inkIn.mock.calls.map(([src]) => src)).toEqual(['a', 'b', 'b']))
})
test('a private page leaves nothing behind, and clearing the history forgets the rest', async () => {
  inkIn.mockResolvedValue('dark')
  const { inkOf, inks } = await import('../../src/lib/glyphs/src/api')
  inkOf('private', false)
  await vi.waitFor(() => expect(inkOf('private', false)).toBe('dark'))
  expect(localStorage.getItem('orden:inks')).toBeNull()
  inkOf('open')
  await vi.waitFor(() => expect(localStorage.getItem('orden:inks')).not.toBeNull())
  ;(await inks()).forgetInks()
  expect(localStorage.getItem('orden:inks')).toBeNull()
})
test('every place that draws a site s icon wears its ink', () => {
  const lib = join(import.meta.dirname, '../../src/lib')
  for (const file of [
    'glyphs/src/Icon',
    'marks/src/FileMark',
    'marks/src/TabMark',
    'web-tab/src/WebBar',
    'web-tab/src/WebHistory',
    'web-tab/src/WebTab',
    'agents/src/ui/Question',
    'pass-ui/src/ItemMark',
    'time/src/PlaceIcon',
  ]) {
    expect(readFileSync(join(lib, `${file}.svelte`), 'utf8'), file).toMatch(/<img[^>]*data-ink=/)
  }
})

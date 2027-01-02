import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { fileNameOf } from '@orden/chats/file-name'
import { SvelteMap } from 'svelte/reactivity'
import { idle, settle } from '../../../../../test/effects/settle'
import type { Made } from '../files.svelte'

const here = new SvelteMap([['small', 'blob:small']])
const asked = new Set<string>()
let anew: Made | undefined
vi.mock('./urls.svelte', () => ({
  fileUrl: (_chat: string, hash: string, made?: Made) => {
    asked.add(hash)
    if (made) anew = made
    return here.get(hash) ?? null
  },
}))
let seen: ((entries: { isIntersecting: boolean }[]) => void) | undefined
vi.stubGlobal('IntersectionObserver', function (told: typeof seen) {
  seen = told
  return { observe: () => undefined, disconnect: () => (seen = undefined) }
})
vi.stubGlobal('devicePixelRatio', 2)
const Picture = (await import('./Picture.svelte')).default
test('a picture whose preview has too few pixels for the screen is drawn whole once it rests in sight, and the preview stays until then (lxorb/orden-issues#3484)', async () => {
  const size = (width: number, height: number) => ({ width, height })
  const drawn = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1200)
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(675)
  vi.spyOn(HTMLImageElement.prototype, 'clientWidth', 'get').mockReturnValue(480)
  vi.spyOn(HTMLImageElement.prototype, 'clientHeight', 'get').mockReturnValue(270)
  const file = {
    hash: 'whole',
    preview: 'small',
    name: fileNameOf('a'),
    size: 1,
    type: 'image/webp',
    ...size(1920, 1080),
  }
  const target = document.body.appendChild(document.createElement('div'))
  const given = vi.fn(() => file)
  const props = Object.defineProperty({ chat: 'c', file }, 'file', { get: given })
  const shown = mount(Picture, { target, props })
  const image = target.querySelector('img')
  const loads = async () => {
    image?.dispatchEvent(new Event('load'))
    await settle()
  }
  await loads()
  expect(seen).toBeUndefined()
  drawn.mockReturnValue(480)
  await loads()
  seen?.([{ isIntersecting: true }])
  seen?.([{ isIntersecting: false }])
  await idle(300)
  expect([...asked]).toEqual(['small'])
  seen?.([{ isIntersecting: true }])
  await vi.waitFor(() => expect([...asked, image?.src]).toEqual(['small', 'whole', 'blob:small']))
  here.set('whole', 'blob:whole')
  await settle()
  expect(image?.src).toBe('blob:whole')
  await unmount(shown)
  given.mockClear()
  const whole = new Blob(['whole'])
  expect(await anew?.(whole)).toBe(whole)
  expect(given).not.toHaveBeenCalled()
  target.remove()
})

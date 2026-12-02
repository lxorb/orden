import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import type { SharePlace } from './kept'

const ShareSheet = (await import('./ShareSheet.svelte')).default
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  document.body.replaceChildren()
})
const PLACES: SharePlace[] = [
  { id: '/home', label: 'Top of space' },
  { id: '/home/Trips', label: 'Trips', children: [{ id: '/home/Trips/Alps', label: 'Alps' }] },
  { id: '/home/Work', label: 'Work' },
]
const SPACES = [
  { id: 'home', name: 'Home' },
  { id: 'work', name: 'Work' },
]
function host(more: Record<string, unknown> = {}) {
  const said = { saved: 0, cancelled: 0, places: [] as string[], spaces: [] as string[] }
  shown = mount(ShareSheet, {
    target: document.body,
    props: {
      open: true,
      heading: 'Save to Orden Notes',
      preview: { lines: 'Read this\nhttps://x.test/a', count: 3, picture: null, files: 2 },
      count: '1 text, 2 pictures',
      title: 'A page',
      spaces: SPACES,
      space: 'home',
      placesLabel: 'Folder',
      places: PLACES,
      place: '/home/Trips/Alps',
      onplace: (id: string) => said.places.push(id),
      onspace: (id: string) => said.spaces.push(id),
      onsave: () => {
        said.saved++
      },
      oncancel: () => {
        said.cancelled++
      },
      ...more,
    },
  })
  flushSync()
  return said
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-share-place]')]
const labels = () => rows().map((one) => one.querySelector('.orden-row-label')?.textContent)
const chosen = () => rows().find((one) => one.classList.contains('is-on'))?.dataset.sharePlace
test('shows what was shared, with its title to type over, its first lines and its count', () => {
  host()
  expect(document.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Save to Orden Notes')
  expect(document.querySelector<HTMLInputElement>('[data-share-title]')?.value).toBe('A page')
  expect(document.querySelector('[data-share-lines]')?.textContent).toBe('Read this\nhttps://x.test/a')
  expect(document.querySelector('[data-share-count]')?.textContent).toBe('1 text, 2 pictures')
})
test('opens the folders on the way to the place kept, and that place is the one chosen', () => {
  host()
  expect(labels()).toEqual(['Top of space', 'Trips', 'Alps', 'Work'])
  expect(chosen()).toBe('/home/Trips/Alps')
  expect(rows()[1]?.getAttribute('aria-expanded')).toBe('true')
})
test('a caret folds and unfolds without choosing, and a row is chosen by a tap', () => {
  const said = host()
  rows()[1]?.querySelector<HTMLElement>('[data-share-twist]')?.click()
  flushSync()
  expect(labels()).toEqual(['Top of space', 'Trips', 'Work'])
  expect(said.places).toEqual([])
  rows()[2]?.click()
  flushSync()
  expect(said.places).toEqual(['/home/Work'])
})
test('a space is chosen by its chip', () => {
  const said = host()
  const chips = () => [...document.querySelectorAll<HTMLElement>('[data-share-space]')]
  expect(chips().map((one) => [one.dataset.shareSpace, one.getAttribute('aria-checked')])).toEqual([
    ['home', 'true'],
    ['work', 'false'],
  ])
  chips()[1]?.click()
  expect(said.spaces).toEqual(['work'])
})
test('Save saves, Cancel cancels, and with no place there is nothing to save', async () => {
  const said = host()
  document.querySelector<HTMLButtonElement>('[data-share-save]')?.click()
  document.querySelector<HTMLButtonElement>('[data-share-cancel]')?.click()
  await vi.waitFor(() => expect([said.saved, said.cancelled]).toEqual([1, 1]))
  if (shown) void unmount(shown)
  document.body.replaceChildren()
  host({ place: null, places: [], spaces: [], title: null })
  expect(document.querySelector<HTMLButtonElement>('[data-share-save]')?.disabled).toBe(true)
  expect(document.querySelector('[data-share-space]')).toBe(null)
  expect(document.querySelector('[data-share-title]')).toBe(null)
})

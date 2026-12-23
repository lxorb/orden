import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { keepShared, lastShared, type SharePlace } from './kept'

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
const ITEMS = [
  { name: '', mime: 'text/plain', size: 0, text: 'Read this\nhttps://x.test/a' },
  { name: 'a.pdf', mime: 'application/pdf', size: 3, text: null },
]
function host(more: Record<string, unknown> = {}) {
  localStorage.clear()
  keepShared('notes', 'home', '/home/Trips/Alps')
  const answers: unknown[] = []
  shown = mount(ShareSheet, {
    target: document.body,
    props: {
      app: 'notes',
      heading: 'Save to Orden Notes',
      arrived: { action: '', subject: '', items: ITEMS },
      bytes: new Map(),
      words: 'A page',
      spaces: SPACES,
      placesLabel: 'Folder',
      placesOf: (space: string | null) => (space === 'home' ? PLACES : []),
      save: (title: string, place: SharePlace, space: string | null) => Promise.resolve([title, place.id, space]),
      failed: (place: SharePlace) => `Not in ${place.label}`,
      onanswer: (answer: unknown) => answers.push(answer),
      ...more,
    },
  })
  flushSync()
  return answers
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-share-place]')]
const labels = () => rows().map((one) => one.querySelector('.orden-row-label')?.textContent)
const chosen = () => rows().find((one) => one.classList.contains('is-on'))?.dataset.sharePlace
test('shows what was shared, with its title to type over, its first lines and its count', () => {
  host()
  expect(document.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Save to Orden Notes')
  expect(document.querySelector<HTMLInputElement>('[data-share-title]')?.value).toBe('A page')
  expect(document.querySelector('[data-share-lines]')?.textContent).toBe('Read this\nhttps://x.test/a')
  expect(document.querySelector('[data-share-count]')?.textContent).toBe('1 text, 1 file')
})
test('opens the folders on the way to the place kept, and that place is the one chosen', () => {
  host()
  expect(labels()).toEqual(['Top of space', 'Trips', 'Alps', 'Work'])
  expect(chosen()).toBe('/home/Trips/Alps')
  expect(rows()[1]?.getAttribute('aria-expanded')).toBe('true')
})
test('a caret folds and unfolds without choosing, and a row is chosen by a tap', () => {
  host()
  rows()[1]?.querySelector<HTMLElement>('[data-share-twist]')?.click()
  flushSync()
  expect(labels()).toEqual(['Top of space', 'Trips', 'Work'])
  expect(chosen()).toBe(undefined)
  rows()[2]?.click()
  flushSync()
  expect(chosen()).toBe('/home/Work')
})
test('a space is chosen by its chip, and with no place in it there is nothing to save', () => {
  host()
  const chips = () => [...document.querySelectorAll<HTMLElement>('[data-share-space]')]
  const on = () => chips().map((one) => [one.dataset.shareSpace, one.getAttribute('aria-checked')])
  expect(on()).toEqual([
    ['home', 'true'],
    ['work', 'false'],
  ])
  chips()[1]?.click()
  flushSync()
  expect(on().map(([, checked]) => checked)).toEqual(['false', 'true'])
  expect(document.querySelector<HTMLButtonElement>('[data-share-save]')?.disabled).toBe(true)
})
test('a save that fails says so and can be tried again; one that lands is answered once and its place is kept', async () => {
  let works = false
  const save = (title: string, place: SharePlace) =>
    works ? Promise.resolve([title, place.id]) : Promise.reject(new Error('full'))
  const answers = host({ save })
  const press = () => document.querySelector<HTMLButtonElement>('[data-share-save]')?.click()
  rows()[3]?.click()
  flushSync()
  press()
  await vi.waitFor(() => expect(document.querySelector('[data-share-trouble]')?.textContent).toBe('Not in Work'))
  expect([answers, lastShared('notes').places.home]).toEqual([[], '/home/Trips/Alps'])
  works = true
  press()
  await vi.waitFor(() => expect(answers).toEqual([['A page', '/home/Work']]))
  expect(lastShared('notes').places.home).toBe('/home/Work')
})
test('Cancel answers with nothing', () => {
  const answers = host()
  document.querySelector<HTMLButtonElement>('[data-share-cancel]')?.click()
  expect(answers).toEqual([null])
})

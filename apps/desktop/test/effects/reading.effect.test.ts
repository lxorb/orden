import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { Text } from '@orden/editor'
import type { Place } from '../../src/lib/documents/src/api'
import { world } from './reading-embed-world.svelte'
import { idle } from './settle'

const ROW = 24
const WORDS = 18
let top = 0
vi.mock('../../src/lib/reading/src/drawn.svelte', () => ({ inlineFiles: () => () => undefined }))
vi.mock('../../src/lib/reading/src/render', () => ({
  readingHtml: async (source: { text: string }) => {
    await Promise.resolve()
    const line = (one: string, at: number) =>
      one &&
      `<!--line ${String(at)}-->` +
        (one.startsWith('# ')
          ? `<h1 id="${one.slice(2).toLowerCase()}">${one.slice(2)}</h1>`
          : `<p>${one === '![[Flow]]' ? world.embedded : one}</p>`)
    return source.text.split('\n').map(line).join('')
  },
  unreadableHtml: (text: string) => text,
  tagAnchor: (tag: string) => `#${tag}`,
}))
vi.mock('../../src/lib/ui-kit/src/scrollbar', () => ({ scrollbar: () => ({ destroy: () => undefined }) }))
vi.mock('../../src/lib/sharing/src/api', () => ({ trustsHtmlIn: () => false }))
vi.mock('../../src/lib/link-index/src/api', () => ({
  links: {
    get version() {
      return world.version
    },
    index: () => null,
    locksSeen: () => '',
    reachedOf: () => null,
  },
}))
vi.mock('../../src/lib/shortcuts/src/api', () => ({
  shortcuts: {
    pressed: (id: string, event: KeyboardEvent) => id === 'edit.find' && event.key === 'f',
    tip: () => () => () => undefined,
    hint: () => '',
  },
}))
const tab = {
  id: 't1',
  path: '/s/Trip.md',
  shown: 'Trip',
  place: undefined as Place | undefined,
  get doc() {
    return world.doc
  },
  get drawn() {
    return world.doc
  },
  note: {
    get live() {
      return { text: Text.of(world.doc.split('\n')) }
    },
    get revision() {
      return world.revision
    },
  },
}
vi.mock('../../src/lib/workspace/src/api', () => ({
  workspace: {
    rootAround: () => null,
    placeOf: () => tab.place,
    seen: (_tab: unknown, place: Place) => {
      tab.place = place
    },
    toggleReading: () => undefined,
  },
}))
const Reading = (await import('../../src/lib/reading/src/Reading.svelte')).default
const rowOf = (one: Element) => (one.parentElement ? [...one.parentElement.children].indexOf(one) : 0)
Element.prototype.getBoundingClientRect = function (this: Element) {
  return this.classList.contains('scroller')
    ? new DOMRect(0, 0, 800, 600)
    : new DOMRect(0, rowOf(this) * ROW - top, 800, ROW)
}
Element.prototype.scrollIntoView = function (this: Element) {
  top = rowOf(this) * ROW
}
Object.defineProperties(Element.prototype, {
  scrollTop: {
    configurable: true,
    get(this: Element) {
      return this.classList.contains('scroller') ? top : 0
    },
    set(this: Element, value: number) {
      if (this.classList.contains('scroller')) top = value
    },
  },
  clientHeight: { configurable: true, get: () => 600 },
  scrollHeight: { configurable: true, get: () => 100_000 },
})
let shown: ReturnType<typeof mount> | null = null
let page: HTMLElement
afterEach(() => {
  if (shown) void unmount(shown)
  shown = null
  document.body.replaceChildren()
  Object.assign(world, { version: 0, revision: 0, embedded: 'first words' })
  tab.place = undefined
  top = 0
})
async function opened(doc: string) {
  world.doc = doc
  const target = document.body.appendChild(document.createElement('div'))
  shown = mount(Reading, { target, props: { tab: tab as never, focused: true } })
  flushSync()
  await idle(80)
  page = target.querySelector('article')!
  document.elementFromPoint = (_x: number, y: number) =>
    (y + top) % ROW < WORDS ? (page.children[Math.floor((y + top) / ROW)] ?? null) : page
  return target
}
async function readTo(at: number) {
  top = at
  page.closest('.scroller')?.dispatchEvent(new Event('scroll'))
  await idle(50)
}
const lines = Array.from({ length: 300 }, (_, at) => `Day ${String(at)} of the trip.`).join('\n\n')
const lineOf = (doc: string, words: string) => doc.slice(0, doc.indexOf(words)).split('\n').length - 1
const NOTES = [
  ['under the last heading', `# Trip\n\nShort start.\n\n# Diary\n\n${lines}`],
  ['before the first heading', `${lines}\n\n# Later\n\nEnd.`],
  ['between two headings', `# Trip\n\n${lines}\n\n# Home\n\nEnd.`],
] as const
test.each(NOTES)(
  'a reader %s stays there when another note is saved, and hands the editor that place',
  async (_, doc) => {
    await opened(doc)
    await readTo(4820)
    expect(tab.place?.top.line).toBeGreaterThan(lineOf(doc, 'Day 150 '))
    world.version++
    flushSync()
    await idle(400)
    expect(Math.abs(top - 4820)).toBeLessThan(ROW)
  },
)
test.each(NOTES)('the reading view opens where the editor was left, %s', async (_, doc) => {
  tab.place = { doc: Text.of([doc]), caret: 0, top: { line: lineOf(doc, 'Day 200 '), lift: 0 }, folds: [] }
  await opened(doc)
  expect(top).toBeGreaterThan(2000)
})
test('an embedded note saved elsewhere shows its new words', async () => {
  await opened('Today\n\n![[Flow]]')
  expect(page.textContent).toBe('Todayfirst words')
  world.embedded = 'second words'
  world.version++
  flushSync()
  await idle(400)
  expect(page.textContent).toBe('Todaysecond words')
})
test('the find bar counts the page as it is now, and stays shut for a press in a dialog over it', async () => {
  const target = await opened('alpha beta')
  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.setAttribute('role', 'dialog')
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }))
  flushSync()
  expect(target.querySelector('input')).toBeNull()
  dialog.remove()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }))
  flushSync()
  const field = target.querySelector('input')!
  field.value = 'beta'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  const tally = () => target.querySelector('.tally')?.textContent
  await vi.waitFor(() => expect(tally()).toBe('1 of 1'))
  world.doc = 'beta beta beta'
  world.revision++
  flushSync()
  await vi.waitFor(() => expect(tally()).toBe('1 of 3'))
})

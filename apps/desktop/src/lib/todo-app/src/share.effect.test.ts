import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  added: [] as { title: string; labels: readonly string[] }[],
  said: [] as string[],
  opened: [] as string[],
}))
const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
})
vi.mock('../../tasks-model/src/api', async (original) => ({
  ...(await original<typeof import('../../tasks-model/src/api')>()),
  todos: {
    todos: [{ labels: ['home', 'reading'], done: false, id: 'x' }],
    add: (patch: { title: string; labels: readonly string[] }) => {
      world.added.push({ title: patch.title, labels: patch.labels })
      return Promise.resolve({ ok: true, value: { id: `t${world.added.length}` } })
    },
  },
}))
vi.mock('../../share-sheet/src/shown', async (original) => ({
  ...(await original<typeof import('../../share-sheet/src/shown')>()),
  sayShared: (words: string, onopen?: () => void) => {
    world.said.push(words)
    onopen?.()
  },
}))
const { askTodo } = await import('./share')
const { shareSheet, shareShown } = await import('../../share-sheet/src/api')
await Promise.all([shareSheet(), shareShown()])
const SHARE = JSON.stringify({ subject: 'Alpine huts', items: [{ text: 'https://huts.test/list' }] })
async function sheet() {
  await vi.waitFor(() => expect(document.querySelector('[data-share-sheet]')).not.toBe(null))
  flushSync()
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-share-place]')]
const cleared = () => vi.waitFor(() => expect(document.body.innerHTML).toBe(''))
afterEach(cleared)
beforeEach(() => {
  world.added = []
  world.said = []
  world.opened = []
})
test('shared words become a todo with the label chosen, the choice kept for the next share', async () => {
  const done = askTodo(SHARE, (id) => world.opened.push(id))
  await sheet()
  expect(rows().map((one) => one.textContent.trim())).toEqual(['No label', 'home', 'reading'])
  expect(document.querySelector<HTMLInputElement>('[data-share-title]')?.value).toBe(
    'Alpine huts https://huts.test/list',
  )
  rows()[2]?.click()
  flushSync()
  document.querySelector<HTMLButtonElement>('[data-share-save]')?.click()
  await done
  expect(world.added).toEqual([{ title: 'Alpine huts https://huts.test/list', labels: ['reading'] }])
  expect(world.said).toEqual(['Todo added'])
  expect(world.opened).toEqual(['t1'])
  await cleared()
  const again = askTodo(SHARE, () => undefined)
  await sheet()
  expect(rows().find((one) => one.classList.contains('is-on'))?.dataset.sharePlace).toBe('reading')
  document.querySelector<HTMLButtonElement>('[data-share-cancel]')?.click()
  await again
  expect(world.added).toHaveLength(1)
})
test('a share with no words asks nothing', async () => {
  await askTodo(JSON.stringify({ items: [{ name: 'a.png', size: 3 }] }), () => undefined)
  expect(document.querySelector('[data-share-sheet]')).toBe(null)
})

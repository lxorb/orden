import { readBase } from '@orden/bases'
import { flushSync, mount, unmount } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const made = vi.hoisted(() => ({ titles: [] as string[], path: null as string | null }))
vi.mock('./add', () => ({
  addNote: (_base: unknown, _at: number, _file: unknown, note: { title: string }) => {
    made.titles.push(note.title)
    return Promise.resolve(made.path)
  },
}))
const FormLayout = (await import('./FormLayout.svelte')).default
const base = readBase('views:\n  - type: form\n')
function shown(adds: boolean) {
  const target = document.createElement('div')
  document.body.append(target)
  const kit = {
    live: { base, at: 0, view: base.views[0], columns: [], rows: [] },
    file: null,
    adds,
  }
  const form = mount(FormLayout, { target, props: { kit } as never })
  const title = target.querySelector<HTMLInputElement>('input')
  if (!title) throw new Error('no title field')
  title.value = 'Fix the sync'
  title.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  target.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  return { title, done: () => void unmount(form) }
}
beforeEach(() => {
  made.titles.length = 0
  made.path = null
})
describe('the form, once Send is pressed', () => {
  test('keeps the name that was typed', async () => {
    const { title, done } = shown(true)
    await vi.waitFor(() => expect(made.titles).toEqual(['Fix the sync']))
    await new Promise((settled) => setTimeout(settled, 0))
    flushSync()
    expect(title.value).toBe('Fix the sync')
    done()
  })
  test('keeps what is typed for the next note while the last one is made', async () => {
    made.path = '/space/Fix the sync.md'
    const { title, done } = shown(true)
    flushSync()
    expect(title.value).toBe('')
    title.value = 'Next'
    title.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((settled) => setTimeout(settled, 0))
    flushSync()
    expect(title.value).toBe('Next')
    done()
  })
  test('sends nothing where the note would land in a space shared to be read', async () => {
    const { title, done } = shown(false)
    await new Promise((settled) => setTimeout(settled, 0))
    flushSync()
    expect(made.titles).toEqual([])
    expect(title.value).toBe('Fix the sync')
    done()
  })
})

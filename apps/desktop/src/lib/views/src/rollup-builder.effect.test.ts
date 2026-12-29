import { readBase, readRollup } from '@orden/bases'
import { HERE } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { noteRow } from '@orden/bases/fixtures/rows'
import { type BaseEdit, LiveView } from './live.svelte'
import RollupBuilder from './RollupBuilder.svelte'

test('a new rollup keeps what was picked, and leaves a formula of its name that came meanwhile alone', async () => {
  let file = readBase('views:\n  - type: table\n')
  let free: () => void = () => undefined
  const disk = new Promise<void>((done) => (free = done))
  const store = new LiveView({
    from: HERE,
    scope: null,
    load: () => Promise.resolve(file),
    async change(edit) {
      await disk
      file = edit(file) ?? file
      return true
    },
  })
  await store.reload()
  file = readBase("formulas: { books Count: '1' }\nviews:\n  - type: table\n")
  const rows = [noteRow('a.md', 'books: "[[b]]"'), noteRow('b.md', 'pages: 3')]
  const live = {
    get base() {
      return store.base
    },
    rows,
    answer: { groups: [{ rows }] },
  }
  const changed = (edit: BaseEdit) => store.change(edit)
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(RollupBuilder, { target, props: { kit: { live, changed } } as never })
  const pick = async (label: string, option: string) => {
    target.querySelector<HTMLElement>(`button[aria-label="${label}"]`)?.click()
    flushSync()
    const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (one) => one.textContent.trim() === option,
    )
    found?.click()
    await Promise.resolve()
    flushSync()
  }
  try {
    await pick('Property', 'pages')
    await pick('Summary', 'Sum')
    free()
    await vi.waitFor(() => {
      const { 'books Count': theirs, ...own } = file.formulas
      expect(theirs).toBe('1')
      expect(Object.values(own).map(readRollup)).toEqual([{ relation: 'note.books', property: 'pages', calc: 'sum' }])
    })
  } finally {
    void unmount(shown)
    target.remove()
  }
})

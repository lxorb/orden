import { type Base, held, readBase, readRollup } from '@orden/bases'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import { noteRow } from './fixture'
import { type BaseEdit, LiveView } from './live.svelte'
import RollupBuilder from './RollupBuilder.svelte'

test('a property picked before its summary stays picked', () => {
  const store = new LiveView({
    scope: null,
    load: () => new Promise<Base>(() => undefined),
    change: () => Promise.resolve(true),
  })
  store.base = readBase('views:\n  - type: table\n')
  const rows = [noteRow('a.md', 'books: "[[b]]"'), noteRow('b.md', 'pages: 3')]
  const live = {
    get base() {
      return store.base
    },
    rows,
    answer: { groups: [{ rows }] },
  }
  const change = (edit: BaseEdit) => (store.base = edit(store.base ?? readBase(''), 0))
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(RollupBuilder, { target, props: { kit: { live, change } } as never })
  const pick = (label: string, option: string) => {
    target.querySelector<HTMLElement>(`button[aria-label="${label}"]`)?.click()
    flushSync()
    const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (one) => one.textContent.trim() === option,
    )
    found?.click()
    flushSync()
  }
  try {
    pick('Property', 'pages')
    pick('Summary', 'Sum')
    const names = Object.keys(store.base.formulas)
    expect(names.map((name) => readRollup(held(store.base?.formulas, name) ?? ''))).toEqual([
      { relation: 'note.books', property: 'pages', calc: 'sum' },
    ])
  } finally {
    void unmount(shown)
    target.remove()
  }
})

import { type Base, readBase } from '@orden/bases'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import FilterBuilder from './FilterBuilder.svelte'
import { type BaseEdit, LiveView } from './live.svelte'

test('a filter reaches the base once it says what it asks for, and leaves it when it no longer does', () => {
  const store = new LiveView({
    scope: null,
    load: () => new Promise<Base>(() => undefined),
    change: () => Promise.resolve(true),
  })
  store.base = readBase('views:\n  - type: table\n    order: [file.name]\n')
  const live = {
    get base() {
      return store.base
    },
    get view() {
      return store.base?.views[0]
    },
    rows: [],
  }
  const changed = (edit: BaseEdit) => {
    if (store.base) store.base = edit(store.base, 0)
    return Promise.resolve(true)
  }
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(FilterBuilder, { target, props: { kit: { live, changed } } as never })
  const asked = () => store.base?.views[0]?.filters
  const add = () => {
    ;[...target.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Add a filter')?.click()
    flushSync()
  }
  const fill = (at: number, value: string) => {
    const field = target.querySelectorAll<HTMLInputElement>('input[aria-label="Value"]')[at]
    if (!field) throw new Error('no value to fill in')
    field.value = value
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
  }
  try {
    add()
    expect(target.querySelectorAll('input[aria-label="Value"]')).toHaveLength(1)
    expect(asked()).toBeUndefined()
    fill(0, '12')
    expect(asked()).toBe('file.name == 12')
    add()
    expect(asked()).toBe('file.name == 12')
    fill(1, '7')
    expect(asked()).toEqual({ and: ['file.name == 12', 'file.name == 7'] })
    fill(0, '')
    expect(asked()).toBe('file.name == 7')
    fill(0, '9')
    expect(asked()).toEqual({ and: ['file.name == 9', 'file.name == 7'] })
    fill(0, '')
    store.base = readBase("views:\n  - type: table\n    filters: { and: ['file.name == 7', 'file.name == 8'] }\n")
    flushSync()
    fill(0, '9')
    expect(asked()).toEqual({ and: ['file.name == 9', 'file.name == 7', 'file.name == 8'] })
  } finally {
    void unmount(shown)
    target.remove()
  }
})

import type { EditorView } from '@orden/editor'
import { flushSync } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'
import { expect, test } from 'vitest'
import { shortcuts } from '../src/api'

test('an open editor is given its keys when they change, not when something it reads meanwhile does', () => {
  const read = new SvelteSet<string>()
  let given = 0
  const dispatch = () => {
    read.has('a word')
    given++
  }
  const view = { dispatch } as unknown as EditorView
  shortcuts.apply(view)
  flushSync(() => shortcuts.choose('notion'))
  expect(given).toBe(2)
  flushSync(() => read.add('a word'))
  expect(given).toBe(2)
  flushSync(() => shortcuts.set('format.bold', 'Mod-Alt-b'))
  expect(given).toBe(3)
  shortcuts.forget(view)
  flushSync(() => shortcuts.choose('default'))
  expect(given).toBe(3)
})

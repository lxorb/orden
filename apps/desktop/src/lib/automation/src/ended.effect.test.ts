import { SvelteMap } from 'svelte/reactivity'
import { expect, test } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { ended } from './ended.svelte'

test('a search is waited for until it ends, and no longer', async () => {
  const state = new SvelteMap([['running', true]])
  let over = false
  const waiting = ended({
    get running() {
      return state.get('running') === true
    },
  }).then(() => (over = true))
  await settle()
  expect(over).toBe(false)
  state.set('running', false)
  await waiting
  expect(over).toBe(true)
})

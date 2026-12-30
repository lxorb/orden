import { flushSync } from 'svelte'
import { expect, onTestFinished, test } from 'vitest'
import { Kept } from '../../src/lib/platform/src/api'
import { root, watch } from './runes.svelte'

test('what is kept is followed by the effect that asked for it first', () => {
  let one: Kept<number> | undefined
  const kept = () => (one ??= new Kept('orden:outline-folds', (saved) => (typeof saved === 'number' ? saved : 0)))
  const seen: number[] = []
  onTestFinished(root(() => watch(() => void seen.push(kept().value))))
  flushSync()
  kept().change(() => 1)
  flushSync()
  expect(seen).toEqual([0, 1])
})

import { flushSync } from 'svelte'
import { expect, test } from 'vitest'

interface Signal {
  reactions: unknown[] | null
}
interface Runtime {
  state(value: unknown): Signal
  derived(fn: () => unknown): Signal
  get(signal: Signal): unknown
  set(signal: Signal, value: unknown): void
  untrack(fn: () => unknown): unknown
  effect_root(fn: () => void): () => void
  render_effect(fn: () => void): void
}
const RUNTIME = ['svelte', 'internal', 'client'].join('/')
const $ = (await import(RUNTIME)) as Runtime
const readers = (source: Signal) => source.reactions?.length ?? 0
test('a derived read first untracked and then by an effect lets go of what it read once the effect is gone (#2286)', () => {
  const members = $.state([])
  const me = $.state('a')
  const mine = $.derived(() => ($.get(members) as string[]).map((one) => one === $.get(me)))
  $.untrack(() => $.get(mine))
  $.set(members, ['a'])
  const stop = $.effect_root(() => {
    $.render_effect(() => {
      $.get(mine)
    })
  })
  flushSync()
  expect([readers(members), readers(me)]).toEqual([1, 1])
  stop()
  flushSync()
  expect([readers(members), readers(me)]).toEqual([0, 0])
})

import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import BatchHeld from './BatchHeld.svelte'
import BatchMerged from './BatchMerged.svelte'
import { settle } from './settle'

interface Named {
  name: string
}
interface Shown {
  put: (next: Named | null, answer?: Promise<string>) => void
  show: (open: boolean) => void
}
let shown: object | null = null
function later() {
  let resolve: (answer: string) => void = () => undefined
  const promise = new Promise<string>((go) => (resolve = go))
  return { promise, resolve }
}
const text = () => document.body.textContent.trim()
function up() {
  const made = mount(BatchHeld, { target: document.body }) as Shown
  shown = made
  return made
}
setFlagsFromString('--expose-gc')
const collect = runInNewContext('gc') as () => void
afterEach(async () => {
  if (shown) await unmount(shown)
  shown = null
})
test('an {#await} on the page keeps nothing that was let go', async () => {
  const { put } = up()
  const old = (() => {
    const one = { name: 'one' }
    put(one)
    flushSync()
    return new WeakRef(one)
  })()
  await settle()
  put(null)
  flushSync()
  await settle()
  collect()
  expect(old.deref()).toBeUndefined()
})
test('nor does one drawn by a change that an effect made during a change', async () => {
  const made = mount(BatchMerged, { target: document.body }) as { put: (next: object | null) => void }
  shown = made
  flushSync()
  const old = (() => {
    const one = { name: 'one', open: false, next: { name: 'two', open: true } }
    made.put(one)
    flushSync()
    return new WeakRef(one)
  })()
  await settle()
  expect(text()).toBe('two')
  made.put({ name: 'three', open: true })
  flushSync()
  await settle()
  collect()
  expect(text()).toBe('three')
  expect(old.deref()).toBeUndefined()
})
test('of two answers under way the later question is answered, in either order', async () => {
  const { put } = up()
  for (const laterFirst of [true, false]) {
    const [first, second] = [later(), later()]
    put({ name: 'one' }, first.promise)
    flushSync()
    await settle()
    expect(text()).toBe('one one')
    put({ name: 'two' }, second.promise)
    flushSync()
    const answers = [
      () => {
        first.resolve('of one')
      },
      () => {
        second.resolve('of two')
      },
    ]
    for (const answer of laterFirst ? answers.reverse() : answers) {
      answer()
      await settle()
    }
    expect(text()).toBe('two two of two')
  }
})
test('an answer to what is gone draws nothing, and what comes back asks again', async () => {
  const { put, show } = up()
  const late = later()
  put({ name: 'one' }, late.promise)
  flushSync()
  await settle()
  show(false)
  flushSync()
  put({ name: 'two' }, late.promise)
  flushSync()
  late.resolve('late')
  await settle()
  expect(text()).toBe('')
  show(true)
  flushSync()
  await settle()
  expect(text()).toBe('two two late')
  if (shown) await unmount(shown)
  shown = null
  await settle()
  expect(text()).toBe('')
})

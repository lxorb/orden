import { expect, test } from 'vitest'
import { Latest } from './stage.svelte'

test('one is in the air at a time, and whoever asks meanwhile is answered by one that saw what they asked for', async () => {
  let wanted = 0
  const sent: number[] = []
  const landings: (() => void)[] = []
  const latest = new Latest(() => {
    sent.push(wanted)
    return new Promise<void>((land) => landings.push(land))
  })
  const settled = () => new Promise((go) => setTimeout(go, 0))
  const answered: number[] = []
  const ask = (one: number) => {
    wanted = one
    void latest.put().then(() => answered.push(one))
  }
  for (const one of [1, 2, 3]) ask(one)
  await settled()
  expect(sent).toEqual([1])
  landings.shift()?.()
  await settled()
  expect([sent, answered]).toEqual([[1, 3], [1]])
  ask(4)
  landings.shift()?.()
  await settled()
  expect([sent, answered]).toEqual([
    [1, 3, 4],
    [1, 2, 3],
  ])
  landings.shift()?.()
  await settled()
  expect(answered).toEqual([1, 2, 3, 4])
})
test('one that fails is not the last: what was asked meanwhile, and after, is sent', async () => {
  let sent = 0
  const latest = new Latest(() => (++sent < 3 ? Promise.reject(new Error('not now')) : Promise.resolve()))
  const said = await Promise.allSettled([latest.put(), latest.put()])
  expect(said.map((one) => one.status)).toEqual(['rejected', 'rejected'])
  await latest.put()
  expect(sent).toBe(3)
})

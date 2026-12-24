import { expect, test, vi } from 'vitest'
import { Departures } from '../src/api'

function device(here: string | null | undefined) {
  const world = { here, gone: ['deleted'], held: ['ana', 'bo', 'deleted'], reads: true, writes: true }
  const forgot: [string, boolean][] = []
  let begin = (): void => undefined
  let ending: Promise<void> | undefined
  const holding = {
    accounts: () => (world.reads ? Promise.resolve(world.held) : Promise.reject(new Error('unreadable'))),
    forget: async (who: string, all: boolean) => {
      if (!world.writes) throw new Error('disk busy')
      begin()
      await ending
      forgot.push([who, all])
      world.held = world.held.filter((one) => one !== who)
    },
  }
  const slowly = () => {
    let end = (): void => undefined
    ending = new Promise((go) => (end = go))
    return { begun: new Promise<void>((go) => (begin = go)), end }
  }
  const signed = { here: () => world.here, gone: (who: string) => world.gone.includes(who) }
  return { world, forgot, slowly, departures: new Departures('things', [holding], signed) }
}

test('each start forgets what accounts no longer signed in left, all of a deleted one, and nothing of the one here (lxorb/orden-issues#2970)', async () => {
  const { world, forgot, departures } = device('ana')
  world.writes = false
  await departures.settle()
  expect(forgot).toEqual([])
  world.writes = true
  await departures.settle()
  expect(forgot).toEqual([
    ['bo', false],
    ['deleted', true],
  ])
  expect(world.held).toEqual(['ana'])
})
test('while the accounts or the one signed in are not known, nothing is forgotten, and it is once they are', async () => {
  const { world, forgot, departures } = device(undefined)
  await departures.settle()
  Object.assign(world, { here: null, reads: false })
  await departures.settle()
  expect(forgot).toEqual([])
  world.reads = true
  await vi.waitFor(() => expect(forgot).toHaveLength(3), 5000)
})
test('an account that comes back waits for what is being forgotten of it, and then keeps what it has', async () => {
  const { world, forgot, departures, slowly } = device(null)
  world.held = ['ana']
  const { begun, end } = slowly()
  const settled = departures.settle()
  await begun
  world.here = 'ana'
  const arrived = departures.arrives('ana').then(() => forgot.length)
  setTimeout(end)
  expect(await arrived).toBe(1)
  await settled
  world.held = ['ana']
  await departures.settle()
  expect([forgot.length, world.held]).toEqual([1, ['ana']])
})

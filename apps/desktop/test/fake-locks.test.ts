import { expect, test } from 'vitest'
import { fakeLocks } from './fake-locks'

async function story(locks: LockManager) {
  const seen: string[] = []
  const name = `orden:file:${crypto.randomUUID()}`
  let letGo = (): unknown => undefined
  const first = locks.request(name, () => new Promise<string>((go) => (letGo = () => go('first'))))
  const second = locks.request(name, () => (seen.push('second ran'), 'second'))
  await locks.request(name, { ifAvailable: true }, (lock) => seen.push(`free ${String(lock !== null)}`))
  seen.push(`held ${(await locks.query()).held?.filter((one) => one.name === name).length ?? 0}`)
  const calling = new AbortController()
  const called = locks.request(name, { signal: calling.signal }, () => 'never')
  calling.abort()
  seen.push(await called.catch((error: unknown) => `called off ${(error as Error).name}`))
  letGo()
  seen.push(`${await first} ${await second}`)
  let stays = (): unknown => undefined
  const stolen = locks.request(name, () => new Promise<string>((go) => (stays = () => go('kept'))))
  await locks.request(name, { ifAvailable: true }, (lock) => seen.push(`free ${String(lock !== null)}`))
  seen.push(await locks.request(name, { steal: true }, () => 'stole'))
  seen.push(await stolen.catch((error: unknown) => `stolen ${(error as Error).name}`))
  stays()
  seen.push(await locks.request(name, () => 'after'))
  return seen
}
test('the fake locks answer as the real ones do, turn by turn', async () => {
  const real = await story(navigator.locks)
  expect(real).toEqual([
    'free false',
    'held 1',
    'called off AbortError',
    'second ran',
    'first second',
    'free false',
    'stole',
    'stolen AbortError',
    'after',
  ])
  expect(await story(fakeLocks())).toEqual(real)
})

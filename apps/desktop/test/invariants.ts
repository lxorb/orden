import { afterEach, expect, vi } from 'vitest'

const broken = vi.hoisted(() => [] as string[])
vi.mock('../src/lib/platform/src/invariant', async (original) => {
  const real = await original<{ stands: (holds: boolean, name: never) => boolean }>()
  return {
    ...real,
    stands: (holds: boolean, name: never) => {
      if (!holds) broken.push(name)
      return real.stands(holds, name)
    },
  }
})
export function brokeAsMeant(name: string) {
  expect(broken, 'the invariant the test means to break').toContain(name)
  broken.splice(0, broken.length, ...broken.filter((one) => one !== name))
}
afterEach(() => {
  const names = [...new Set(broken.splice(0))]
  if (names.length) throw new Error(`an invariant broke in the test, caught or not: ${names.join(', ')}`)
})

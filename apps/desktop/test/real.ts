import { types } from 'node:util'
import { vi } from 'vitest'

type Kept = Record<string, unknown>
type Original = <T>() => Promise<T>
type Factory = (original: Original) => unknown
const plain = (one: unknown): one is Kept =>
  typeof one === 'object' && one !== null && Object.getPrototypeOf(one) === Object.prototype
function changed(was: unknown, said: Kept): unknown {
  if (typeof was !== 'object' || was === null || was === said) return said
  const fixed = Object.keys(said).some((key) => Object.getOwnPropertyDescriptor(was, key)?.configurable === false)
  if (fixed || types.isProxy(was)) return Object.setPrototypeOf(said, was)
  for (const key of Object.keys(said))
    Object.defineProperty(was, key, {
      configurable: true,
      enumerable: true,
      get: () => said[key],
      set: (next) => {
        said[key] = next
      },
    })
  return was
}
function onReal(factory: Factory) {
  let said: Kept | null = null
  let loading = false
  return async (original: Original) => {
    const made = said ?? ((await factory(original)) as Kept)
    const over = (said ??= made)
    const inside = loading
    loading = true
    const real = await original<Kept>().finally(() => (loading = inside))
    const own: Kept = {}
    const lend = (name: string, get: () => unknown) =>
      Object.defineProperty(own, name, { configurable: true, enumerable: true, get })
    for (const name of Object.keys(real)) lend(name, () => real[name])
    const parts: string[] = []
    for (const [name, change] of Object.entries(Object.getOwnPropertyDescriptors(over))) {
      const part: unknown = change.value
      if (plain(part)) {
        let laid: unknown
        lend(name, () => (laid ??= changed(real[name], part)))
        parts.push(name)
      } else Object.defineProperty(own, name, change)
    }
    if (inside) return own
    const gone = Object.keys(over).filter((name) => !(name in real))
    if (gone.length) throw new Error(`the mocked module has no ${gone.join(', ')}`)
    parts.forEach((name) => own[name])
    return own
  }
}
type Request = (url: string, node: unknown, callers: string[], mocked: unknown) => Promise<unknown>
const { __vitest_mocker__: mocker } = globalThis as unknown as {
  __vitest_mocker__: { requestWithMockedModule: Request }
}
const request = mocker.requestWithMockedModule.bind(mocker)
mocker.requestWithMockedModule = (url, node, callers, mocked) => request(url, node, [...callers], mocked)
const mock = vi.mock.bind(vi)
const doMock = vi.doMock.bind(vi)
const standing = (path: unknown, factory: unknown) =>
  typeof factory === 'function' && typeof path === 'string' && /^(\.|@orden)/.test(path)
    ? onReal(factory as Factory)
    : factory
Object.assign(vi, {
  mock(path: string, factory?: never) {
    mock(path, standing(path, factory) as never)
  },
  doMock(path: string, factory?: never) {
    return doMock(path, standing(path, factory) as never)
  },
})

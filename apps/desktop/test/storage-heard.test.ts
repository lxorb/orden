import { expect, onTestFinished, test, vi } from 'vitest'
import { heardElsewhere } from '../src/lib/platform/src/stored'

test('a store hears its own keys and a storage cleared in another window, and stops when asked', () => {
  const world = new EventTarget()
  vi.stubGlobal('window', world)
  onTestFinished(() => void vi.unstubAllGlobals())
  const heard: (string | null)[] = []
  const stop = heardElsewhere(['orden:a'], (key) => heard.push(key))
  const told = (key: string | null) => world.dispatchEvent(Object.assign(new Event('storage'), { key }))
  for (const key of ['orden:a', 'orden:b', null]) told(key)
  stop()
  told('orden:a')
  expect(heard).toEqual(['orden:a', null])
})

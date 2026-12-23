import { expect, test } from 'vitest'
import { surfaceRegistry } from '../src/api'

test('a surface nobody registered is refused, and one taken back is refused again', async () => {
  const { register, load } = surfaceRegistry<{ time: string }>()
  const refused = "no module has registered the surface 'time'"
  await expect(load('time')).rejects.toThrow(refused)
  const gone = register({ time: () => Promise.resolve({ default: 'the time panel' }) })
  await expect(load('time')).resolves.toEqual({ default: 'the time panel' })
  gone()
  await expect(load('time')).rejects.toThrow(refused)
})

import { expect, test } from 'vitest'
import { registerSurfaces, surfaceLoad, whenNoSurface } from '../src/api'

test('a surface nobody registered is refused, or handed to whatever a build says waits for it', async () => {
  await expect(surfaceLoad('time-panel')).rejects.toThrow("no module has registered the surface 'time-panel'")
  whenNoSurface((id) => Promise.resolve(`waiting for ${id}`))
  await expect(surfaceLoad('time-panel')).resolves.toBe('waiting for time-panel')
  const gone = registerSurfaces({ 'time-panel': () => Promise.resolve('the time panel') })
  await expect(surfaceLoad('time-panel')).resolves.toBe('the time panel')
  gone()
})

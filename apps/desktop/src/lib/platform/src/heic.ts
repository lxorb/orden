import { Asking } from '../../asking/src/api'
import { onePerKey } from './timing'

const turn = onePerKey()
export const jpegOf = (file: Blob): Promise<Blob | null> =>
  turn('heic', async () => {
    const worker = new Asking<Blob>(() => new Worker(new URL('./heic-worker.ts', import.meta.url), { type: 'module' }))
    const jpeg = await worker.ask({ file })
    worker.end()
    return jpeg
  })

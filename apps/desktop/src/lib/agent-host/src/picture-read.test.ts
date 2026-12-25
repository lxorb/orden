import { beforeEach, describe, expect, test, vi } from 'vitest'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]).toString('base64')
const disk: Record<string, string> = {
  '/home/ada/Downloads/heron.png': PNG,
  '/home/ada/Downloads/plans.zip': Buffer.from('PK').toString('base64'),
}
const asked = vi.hoisted(() => [] as unknown[])
const drawn = vi.hoisted((): { dataUrl: string | null } => ({ dataUrl: null }))
vi.mock('../../feedback/src/api', () => ({
  pictureOf: () => Promise.resolve(drawn.dataUrl && { dataUrl: drawn.dataUrl }),
}))
vi.mock('../../platform/src/api', async (real) => ({
  ...(await real<object>()),
  invoke: (command: string, args: { from: { file: string } }) => {
    asked.push([command, args])
    const body = disk[args.from.file]
    return Promise.resolve(
      body ? { status: 'ok', result: { body, base64: true } } : { status: 'error', code: 'failed', message: 'gone' },
    )
  },
}))
const { answerTheCrate } = await import('./crate')
const read = (path: string) => answerTheCrate('agent.picture', { path })
beforeEach(() => {
  asked.length = 0
  drawn.dataUrl = 'data:image/webp;base64,UklGR'
})
describe('a picture file the crate read for an agent', () => {
  test('is drawn at a size a model takes, wherever on the computer it lies', async () => {
    const path = '/home/ada/Downloads/heron.png'
    expect(await read(path)).toEqual({ mime: 'image/webp', data: 'UklGR' })
    expect(asked).toEqual([['agents_picture', { by: 'reader', from: { file: path } }]])
  })
  test('is no picture when the file holds none or cannot be read', async () => {
    expect(await read('/home/ada/Downloads/plans.zip')).toBeNull()
    expect(await read('/home/ada/Downloads/gone.png')).toBeNull()
  })
  test('that cannot be drawn is refused with the way to go on', async () => {
    drawn.dataUrl = null
    await expect(read('/home/ada/Downloads/heron.png')).rejects.toThrow('make a PNG')
    await expect(read('/home/ada/Downloads/IMG_1.HEIC')).rejects.toThrow('make a PNG')
  })
})

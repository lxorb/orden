import { expect, onTestFinished, test, vi } from 'vitest'
import { type Canvas, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { drawnDevice } from '../test/sim-device'

const seen = vi.hoisted(() => ({ printed: [] as string[], parsed: [] as string[], hashed: [] as string[] }))
vi.mock('@orden/markdown/canvas', async (real) => {
  const was = await real<typeof import('@orden/markdown/canvas')>()
  const writeCanvas = (canvas: Canvas) => {
    const text = was.writeCanvas(canvas)
    seen.printed.push(text)
    return text
  }
  return { ...was, writeCanvas }
})
const BOARD = '/device/space/Board.canvas'
const drawn = (text: string): string => {
  const nodes = [{ id: 'a', type: 'text', text, x: 0, y: 0, width: 200, height: 80 }]
  return writeCanvas(readCanvas(JSON.stringify({ nodes, edges: [] })))
}
test('one save of a canvas prints, parses and hashes each of its texts once, and is not written again (lxorb/orden-issues#3261)', async () => {
  const [was, is] = [drawn('One'), drawn('Two')]
  const { engine, disk } = await drawnDevice(BOARD, was, (text) => seen.hashed.push(text))
  await disk.typed(BOARD, is)
  const wrote = vi.spyOn(disk, 'write')
  const parse = JSON.parse
  const parsing = vi.spyOn(JSON, 'parse').mockImplementation((text: string) => {
    if (text.includes('"nodes"')) seen.parsed.push(text)
    return parse(text) as unknown
  })
  onTestFinished(() => parsing.mockRestore())
  for (const list of Object.values(seen)) list.length = 0
  await engine.foreign(BOARD)
  expect(seen).toEqual({ printed: [was, is], parsed: [is, was], hashed: [is] })
  expect(wrote).not.toHaveBeenCalled()
  expect(await engine.core.use(async () => (await engine.core.doc('c1'))?.text())).toBe(is)
  expect(engine.core.numbers.get('c1')?.behind).toBeUndefined()
})

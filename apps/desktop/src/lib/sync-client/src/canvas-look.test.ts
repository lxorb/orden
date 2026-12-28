import { expect, test } from 'vitest'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { drawnDevice } from '../test/sim-device'

type Look = [icon: string, iconColor: string] | null
function drawn(text: string, look: Look): string {
  const [icon, iconColor] = look ?? [null, null]
  const card = { id: 'a', type: 'text' as const, text, x: 0, y: 0, width: 200, height: 80 }
  return writeCanvas({ ...emptyCanvas(), nodes: [card], icon, iconColor })
}
async function device(kind: 'canvas' | 'pages', written: string, known: string) {
  const path = `/device/space/Board.${kind}`
  const { engine, disk } = await drawnDevice(path, written, undefined, known)
  const saves = async (text: string) => {
    await disk.typed(path, text)
    await engine.foreign(path)
    const said = await engine.core.use(async () => (await engine.core.doc('c1'))?.text())
    return { said, file: disk.files.get(path) }
  }
  return { engine, saves }
}
const STAR: Look = ['star', 'violet']
const ROCKET: Look = ['rocket', 'teal']
test.each([
  ['canvas', STAR],
  ['canvas', ROCKET],
  ['canvas', null],
  ['pages', STAR],
  ['pages', ROCKET],
  ['pages', null],
] as const)('a synced %s keeps the icon %j it is saved with (lxorb/orden-issues#3267)', async (kind, look) => {
  const { saves } = await device(kind, drawn('One', STAR), drawn('One', STAR))
  const text = drawn('Two', look)
  expect(await saves(text)).toEqual({ said: text, file: text })
})
test.each(['canvas', 'pages'] as const)(
  'a document from before that never heard of the icon of its %s takes it from the file (lxorb/orden-issues#3267)',
  async (kind) => {
    for (const [text, look] of [
      ['Two', STAR],
      ['One', STAR],
      ['Two', ROCKET],
    ] as const) {
      const { saves, engine } = await device(kind, drawn('One', STAR), drawn('One', null))
      const is = drawn(text, look)
      expect(await saves(is)).toEqual({ said: is, file: is })
      expect(engine.core.hasPending('c1')).toBe(true)
    }
  },
)

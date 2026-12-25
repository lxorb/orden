import { pictureName } from '@orden/markdown/pictures-written'
import { READER } from '../../automation/src/api'
import { pictureOf } from '../../feedback/src/api'
import { Refused } from '../../reader-verbs/src/api'
import { picturesFound } from '../../workspace/src/api'
import { crateBytes } from './pictures'

const MOST_PIXELS = 120_000_000
export const undrawn = (name: string) =>
  new Refused('failed', `${name} cannot be drawn here: make a smaller PNG of it with process and read that`)
export async function pictureLoaded(file: Blob, name: string): Promise<HTMLImageElement> {
  const address = URL.createObjectURL(file)
  try {
    const image = new Image()
    const loaded = await new Promise<boolean>((resolve) => {
      image.onload = () => resolve(true)
      image.onerror = () => resolve(false)
      image.src = address
    })
    if (!loaded || image.naturalWidth * image.naturalHeight > MOST_PIXELS) throw undrawn(name)
    return image
  } finally {
    URL.revokeObjectURL(address)
  }
}
type Shown = { picture: { mime: string; data: string } } | { text: string; truncated: boolean }
export async function fileShown(path: string, held: number): Promise<Shown | null> {
  if (/\.hei[cf]$/i.test(path)) throw undrawn(path)
  const bytes = await crateBytes({ caller: READER }, { held }).catch(() => null)
  if (!bytes) return null
  if (new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-') return (await import('./pdf')).paperShown(bytes)
  const file = (await picturesFound()).pictureFile(bytes, pictureName(path))
  if (typeof file === 'string') return null
  await pictureLoaded(file, path)
  const drawn = await pictureOf(file).catch(() => null)
  const [, mime, data] = /^data:([^;,]+);base64,(.+)$/.exec(drawn?.dataUrl ?? '') ?? []
  if (!mime || !data) throw undrawn(path)
  return { picture: { mime, data } }
}

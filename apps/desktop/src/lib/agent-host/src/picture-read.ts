import { pictureName } from '@orden/markdown/pictures-written'
import { READER } from '../../automation/src/api'
import { pictureOf } from '../../feedback/src/api'
import { Refused } from '../../reader-verbs/src/api'
import { picturesFound } from '../../workspace/src/api'
import { crateBytes } from './pictures'

export async function pictureRead(path: string): Promise<{ mime: string; data: string } | null> {
  const undrawn = new Refused('failed', `${path} cannot be drawn here: make a PNG of it with process and read that`)
  if (/\.hei[cf]$/i.test(path)) throw undrawn
  const bytes = await crateBytes({ caller: READER }, { file: path }).catch(() => null)
  const file = bytes && (await picturesFound()).pictureFile(bytes, pictureName(path))
  if (!file || typeof file === 'string') return null
  const drawn = await pictureOf(file).catch(() => null)
  const [, mime, data] = /^data:([^;,]+);base64,(.+)$/.exec(drawn?.dataUrl ?? '') ?? []
  if (!mime || !data) throw undrawn
  return { mime, data }
}

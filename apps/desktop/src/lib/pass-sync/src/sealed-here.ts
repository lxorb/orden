import { openText, seal } from '@orden/pass/crypto'
import type { Opened } from '@orden/pass/keys'
import { readMeta, type Meta } from './local'

const HIBP = 'hibp'
export async function hibpHere({ root }: Opened): Promise<string> {
  const sealed = await readMeta(HIBP)
  return typeof sealed === 'string' ? await openText(root, sealed, 'local', HIBP).catch(() => '') : ''
}
export async function sealedHibp({ root }: Opened, key: string): Promise<Meta> {
  return [HIBP, key === '' ? null : await seal(root, key, 'local', HIBP)]
}

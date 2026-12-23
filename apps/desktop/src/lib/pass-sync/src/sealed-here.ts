import { openText, seal } from '@orden/pass/crypto'
import type { Opened } from '@orden/pass/keys'
import { readMeta, type Meta } from './local'

const HERE = ['hibp', 'alias'] as const
type Here = (typeof HERE)[number]
export async function openedHere({ root }: Opened, name: Here): Promise<string | null> {
  const sealed = await readMeta(name)
  return typeof sealed === 'string' ? await openText(root, sealed, 'local', name).catch(() => null) : null
}
export async function sealedHere({ root }: Opened, name: Here, text: string): Promise<Meta> {
  return [name, text === '' ? null : await seal(root, text, 'local', name)]
}
export async function movedHere(from: Opened, to: Opened): Promise<Meta[]> {
  return await Promise.all(HERE.map(async (name) => await sealedHere(to, name, (await openedHere(from, name)) ?? '')))
}

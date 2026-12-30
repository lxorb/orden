import { onceLoaded, pressLoaded, sayNotice } from '@orden/contracts'
import { openOwn, quietly } from '../../platform/src/api'

const notes = onceLoaded(async () => {
  if (__ORDEN_APP__ !== 'orden') throw new Error('Only Orden opens notes')
  return Promise.all([import('../../workspace/src/api'), import('../../link-index/src/api')])
})
const targetOf = (name: string): string => name.split(/[#|]/)[0]?.trim() ?? name
export const noteLink = (name: string): string => `orden://open?path=${encodeURIComponent(targetOf(name))}`
export async function openNote(name: string): Promise<void> {
  if (__ORDEN_APP__ !== 'orden') {
    await openOwn(noteLink(name)).catch((error: unknown) => {
      quietly(error)
      sayNotice('Could not open Orden.')
    })
    return
  }
  const [{ workspace }, { links }] = await pressLoaded(notes)
  const target = targetOf(name)
  const active = workspace.activeSpace
  const roots = [
    ...(active ? [active.root] : []),
    ...workspace.spaces.filter((one) => one.id !== active?.id).map((one) => one.root),
  ]
  for (const root of roots) {
    const path = (await links.readOf(root)).reachedOf(root, { kind: 'wikilink', target })
    if (path === null) continue
    await workspace.followLink({ path, target, heading: null, block: null, page: null }, 'plain', root)
    return
  }
  sayNotice('Could not find this note.')
}

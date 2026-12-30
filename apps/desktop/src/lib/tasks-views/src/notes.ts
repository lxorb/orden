import { onceLoaded, pressLoaded, sayNotice } from '@orden/contracts'
import { parseWikilink } from '@orden/markdown/links'
import { openInOrden } from '../../platform/src/api'

const notes = onceLoaded(async () => {
  if (__ORDEN_APP__ !== 'orden') throw new Error('Only Orden opens notes')
  return Promise.all([import('../../workspace/src/api'), import('../../link-index/src/api')])
})
export async function openNote(name: string): Promise<void> {
  const { target, heading, block } = parseWikilink(name) ?? { target: '', heading: null, block: null }
  if (__ORDEN_APP__ !== 'orden') return openInOrden({ target, heading, block })
  const [{ workspace }, { links }] = await pressLoaded(notes)
  const active = workspace.activeSpace
  const roots = [
    ...(active ? [active.root] : []),
    ...workspace.spaces.filter((one) => one.id !== active?.id).map((one) => one.root),
  ]
  for (const root of roots) {
    const path = (await links.readOf(root)).reachedOf(root, { kind: 'wikilink', target })
    if (path === null) continue
    await workspace.followLink({ path, target, heading, block, page: null }, 'plain', root)
    return
  }
  sayNotice('Could not find this note.')
}

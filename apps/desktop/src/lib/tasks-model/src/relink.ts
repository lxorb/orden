import type { SyncFileOp } from '@orden/contracts'
import { findLinks } from '@orden/markdown/links'
import { BY_HAND, type TodoStore } from './store.svelte'

const bare = (path: string) => path.replace(/\.md$/i, '')
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
function movedTarget(target: string, from: string, to: string, folder: boolean): string | null {
  const ext = /\.md$/i.test(target) ? target.slice(-3) : ''
  const plain = bare(target).toLowerCase()
  const was = bare(from).toLowerCase()
  if (!plain.includes('/')) return !folder && plain === nameOf(was) ? nameOf(bare(to)) + ext : null
  if (plain === was) return bare(to) + ext
  return plain.startsWith(`${was}/`) ? bare(to) + bare(target).slice(was.length) + ext : null
}
function relinked(text: string, from: string, to: string, folder = false): string {
  let out = text
  for (const link of findLinks(text).reverse()) {
    if (link.kind !== 'wikilink') continue
    const written = text.slice(link.targetFrom, link.targetTo)
    const lead = written.startsWith('/') ? '/' : ''
    const moved = movedTarget(written.slice(lead.length), from, to, folder)
    if (moved !== null) out = `${out.slice(0, link.targetFrom)}${lead}${moved}${out.slice(link.targetTo)}`
  }
  return out
}
export const followingMoves =
  (store: TodoStore) =>
  (op: SyncFileOp): Promise<unknown> | undefined => {
    if (op.op !== 'moved' || op.kind === 'space' || !op.root || (op.heard && !op.watched)) return
    const { root, into, kind } = op
    return import('../../platform/src/api').then(({ samePath, within }) => {
      const from = within(root, op.from, root)
      const to = within(root, op.to, root)
      if (from === null || to === null || (into !== undefined && !samePath(into, root))) return
      const moved = (description: string) => relinked(description, from, to, kind === 'folder')
      return Promise.all(
        store.todos.flatMap((one) =>
          moved(one.description) === one.description
            ? []
            : [store.change(BY_HAND, one.id, (now) => ({ description: moved(now.description) }))],
        ),
      )
    })
  }

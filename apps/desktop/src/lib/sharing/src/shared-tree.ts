import { sayNotice, workspaceView } from '@orden/contracts'
import { api, account, type SharedItem } from '../../accounts/src/api'
import { withoutExtension } from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'
import type { Keep, sharedWithYou } from './sharing.svelte'

type SharedWithYou = typeof sharedWithYou
const NOTE_END = /\.(md|markdown|mdown|mkd|canvas|pages|base|chat)$/i
const pathOf = (target: string) => target.split('#')[0]?.split('|')[0]?.trim() ?? ''
export async function makeNote(shared: SharedWithYou, item: SharedItem) {
  const token = account.token
  if (!token || !shared.mayMake(item)) return
  const taken = new Set((shared.trees[item.id]?.notes ?? []).map((one) => one.path.toLowerCase()))
  let name = 'Untitled'
  for (let count = 2; taken.has(`${name.toLowerCase()}.md`); count++) name = `Untitled ${String(count)}`
  try {
    const made = await api.makeShared(token, item.id, `${name}.md`, '')
    const tree = await api.sharedTree(token, item.id).catch(() => null)
    if (tree) shared.trees = { ...shared.trees, [item.id]: tree }
    workspaceView().openShared({ ...item, id: made.note.id, path: made.path, name }, '')
  } catch (error) {
    sayNotice(message(error, 'That note could not be made.'))
  }
}
export async function follow(shared: SharedWithYou, fromId: string, target: string, keep?: Keep) {
  const item = shared.rootOf(fromId)
  const wanted = withoutExtension(pathOf(target).toLowerCase())
  const tree = item ? shared.trees[item.id] : undefined
  const note = tree?.notes.find(
    (one) => one.title.toLowerCase() === wanted || withoutExtension(one.path.toLowerCase()) === wanted,
  )
  if (!item || !note) {
    const file = pathOf(target)
    if (item && keep && !NOTE_END.test(file) && /\.[^./]+$/.test(file) && (await shared.handOut(fromId, file, keep))) {
      return
    }
    sayNotice('No access')
    return
  }
  if (note.id === item.id) await shared.open(item)
  else await shared.openBelow(item, note, keep)
}
export async function openWithin(shared: SharedWithYou, item: SharedItem, id: string): Promise<boolean> {
  const token = account.token
  if (!token) return false
  const tree = shared.trees[item.id] ?? (await api.sharedTree(token, item.id).catch(() => null))
  const note = tree?.notes.find((one) => one.id === id && one.kind !== 'file')
  if (!tree || !note) return false
  if (!shared.trees[item.id]) shared.trees = { ...shared.trees, [item.id]: tree }
  await shared.openBelow(item, note)
  return workspaceView().showingShared(id)
}

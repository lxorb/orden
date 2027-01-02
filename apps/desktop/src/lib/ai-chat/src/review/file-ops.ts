import { busy } from '../../../ui-kit/src/api'
import {
  asked,
  shownName,
  insideSpace,
  missingFrom,
  nameOf,
  notePath,
  samePath,
  spaceNamed,
} from '../../../platform/src/api'
import { writeIfAbsent } from '../../../file-writes/src/api'
import { wroteWithAi } from '../../../history/src/api'
import { writerIn } from '../store/models.svelte'
import { fileUndoing, workspace } from '../../../workspace/src/api'
import type { FileAction } from '../../../file-undo/src/api'
import type { Thread } from '../../../ai-providers/src/api'
import type { FileStep } from './files'

async function moved(root: string, from: string, to: string): Promise<void> {
  const { movedIn } = await (await import('../../../automation/src/api')).automationMoving()
  await movedIn(root, from, to, true)
}
function spaceOf({ space }: FileStep, thread: Pick<Thread, 'space'>): { id: string; root: string } {
  const found = spaceNamed(workspace.spaces, space ?? thread.space)
  if (!found) throw new Error('its space is not here')
  return found
}
const noteIn = (root: string, { path }: FileStep): string => insideSpace(root, notePath(path) ?? path)
const unmade = new WeakSet()
function deletion(path: string): Extract<FileAction, { kind: 'delete' }> | null {
  for (const action of [...workspace.undone.stack].reverse()) {
    const step = action.kind === 'many' ? action.steps[0] : action
    if (step?.kind === 'delete' && !unmade.has(step) && samePath(step.path, path)) return step
  }
  return null
}
const cameBackAt = new WeakMap<FileStep, string>()
const tookAway = new WeakMap<FileStep, { space: string; words: string }>()
async function unmake(change: FileStep, { id, root }: ReturnType<typeof spaceOf>): Promise<boolean | null> {
  const path = noteIn(root, change)
  const words = await workspace.noteText(path).catch(() => null)
  if (words !== null) await workspace.remove(path, false).catch(() => undefined)
  if (!(await missingFrom(root, path))) return false
  if (words === null) return null
  tookAway.set(change, { space: id, words })
  const step = deletion(path)
  if (step) unmade.add(step)
  return true
}
async function restore(change: FileStep, path: string): Promise<boolean> {
  const step = deletion(path)
  if (!step) return false
  const { putBack } = await fileUndoing()
  const back = await workspace.undone.inTurn(() => putBack(workspace, step))
  workspace.undone.stack = workspace.undone.stack.flatMap((one): FileAction[] =>
    one === step ? [] : one.kind === 'many' ? [{ ...one, steps: one.steps.filter((x) => x !== step) }] : [one],
  )
  cameBackAt.set(change, back)
  await workspace.loadTree()
  if (!samePath(back, path)) busy.failed(`Back as ${shownName(nameOf(back))}`)
  return true
}
export async function undoFile(change: FileStep, thread: Pick<Thread, 'space'>): Promise<boolean | null> {
  try {
    const space = spaceOf(change, thread)
    if (change.kind === 'made') return await unmake(change, space)
    const { root } = space
    if (change.kind === 'trashed') return await restore(change, insideSpace(root, change.path))
    await moved(root, change.path, change.from)
    return true
  } catch {
    return false
  }
}
async function makeAgain(change: FileStep, thread: Pick<Thread, 'turns'>): Promise<boolean> {
  const took = tookAway.get(change)
  const space = workspace.spaces.find((one) => one.id === took?.space)
  if (!took || !space) return false
  const path = noteIn(space.root, change)
  if ((await workspace.noteText(path).catch(() => null)) !== null) return false
  if (!(await asked(() => writeIfAbsent(path, took.words)))) return false
  wroteWithAi(() => path, writerIn(thread))
  await workspace.fileCame(path, 'file', null)
  await workspace.loadTree()
  return true
}
export async function redoFile(change: FileStep, thread: Pick<Thread, 'space' | 'turns'>): Promise<boolean> {
  if (change.kind === 'made') return makeAgain(change, thread)
  const { root } = spaceOf(change, thread)
  if (change.kind === 'moved') await moved(root, change.from, change.path)
  else await workspace.remove(cameBackAt.get(change) ?? insideSpace(root, change.path), false)
  return true
}

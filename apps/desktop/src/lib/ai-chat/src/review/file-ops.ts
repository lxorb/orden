import { busy } from '../../../ui-kit/src/api'
import { asked, shownName, insideSpace, missingFrom, nameOf, notePath, samePath } from '../../../platform/src/api'
import { writeIfAbsent } from '../../../file-writes/src/api'
import { fileUndoing, workspace } from '../../../workspace/src/api'
import type { FileAction } from '../../../file-undo/src/api'
import type { Thread } from '../../../ai-providers/src/api'
import { type FileStep, spaceNamed } from './files'

async function moved(root: string, from: string, to: string): Promise<void> {
  const { movedIn } = await (await import('../../../automation/src/api')).automationMoving()
  await movedIn(root, from, to, true)
}
function rootOf({ space }: FileStep, thread: Pick<Thread, 'space'>): string {
  const named = space ? spaceNamed(workspace.spaces, space) : undefined
  const root = (named ?? workspace.spaces.find((one) => one.id === thread.space))?.root
  if (!root) throw new Error('its space is not here')
  return root
}
const unmade = new WeakSet()
function deletion(path: string): Extract<FileAction, { kind: 'delete' }> | null {
  for (const action of [...workspace.undone.stack].reverse()) {
    const step = action.kind === 'many' ? action.steps[0] : action
    if (step?.kind === 'delete' && !unmade.has(step) && samePath(step.path, path)) return step
  }
  return null
}
const cameBackAt = new WeakMap<FileStep, string>()
const tookAway = new WeakMap<FileStep, { path: string; words: string }>()
async function unmake(change: FileStep, root: string): Promise<boolean | null> {
  const path = insideSpace(root, notePath(change.path) ?? change.path)
  const words = await workspace.noteText(path).catch(() => null)
  if (words !== null) await workspace.remove(path, false).catch(() => undefined)
  if (!(await missingFrom(root, path))) return false
  if (words === null) return null
  tookAway.set(change, { path, words })
  const step = deletion(path)
  if (step) unmade.add(step)
  return true
}
async function restore(change: FileStep, path: string): Promise<boolean> {
  const step = deletion(path)
  if (!step) return false
  const { putBack } = await fileUndoing()
  const back = await putBack(workspace, step)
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
    const root = rootOf(change, thread)
    if (change.kind === 'made') return await unmake(change, root)
    if (change.kind === 'trashed') return await restore(change, insideSpace(root, change.path))
    await moved(root, change.path, change.from)
    return true
  } catch {
    return false
  }
}
async function makeAgain(change: FileStep): Promise<boolean> {
  const took = tookAway.get(change)
  if (!took || (await workspace.noteText(took.path).catch(() => null)) !== null) return false
  if (!(await asked(() => writeIfAbsent(took.path, took.words)))) return false
  await workspace.fileCame(took.path, 'file', null)
  await workspace.loadTree()
  return true
}
export async function redoFile(change: FileStep, thread: Pick<Thread, 'space'>): Promise<boolean> {
  if (change.kind === 'made') return makeAgain(change)
  const root = rootOf(change, thread)
  if (change.kind === 'moved') await moved(root, change.from, change.path)
  else await workspace.remove(cameBackAt.get(change) ?? insideSpace(root, change.path), false)
  return true
}

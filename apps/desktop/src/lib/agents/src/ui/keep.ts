import { HERE, onceLoaded, pressLoaded } from '@orden/contracts'
import { workspace } from '../../../workspace/src/api'

const dictating = onceLoaded(() => import('../../../dictation/src/api'))
export async function keepInNote(text: string): Promise<void> {
  const front = workspace.active
  if (front?.kind === 'note' && front.path !== null) {
    const { appendTo } = await pressLoaded(dictating)
    const before = front.doc.endsWith('\n\n') ? '' : front.doc.endsWith('\n') ? '\n' : '\n\n'
    if (await appendTo(front.path, `${before}${text}`)) return
  }
  const path = await workspace.noteFrom(text, HERE)
  if (path !== null) await workspace.open(path)
}

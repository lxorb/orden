import type { SharedDoc } from '@orden/editor'
import { wroteWithAi } from '../../history/src/api'
import { workspace } from '../../workspace/src/api'

export function wroteIn(note: SharedDoc, ai: string) {
  const path = workspace.documents.find((one) => one.live === note)?.path
  if (path) wroteWithAi(path, ai)
}

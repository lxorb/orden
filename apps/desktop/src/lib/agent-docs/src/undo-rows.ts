import type { CommandExtension } from '@orden/contracts'
import { workspace } from '../../workspace/src/api'
import { undoSomeIn } from './index'
import { touchedBy } from './touched'

export function undoRows(): CommandExtension[] {
  const path = workspace.active?.path
  if (!path) return []
  return touchedBy(path).map((agent) => ({
    id: `agent-undo:${agent.id}`,
    label: `Undo edits by ${agent.name}`,
    run: () => void undoSomeIn(agent, path, null),
  }))
}

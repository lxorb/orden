import { type CommandExtension, pressLoaded } from '@orden/contracts'
import { workspace } from '../../workspace/src/api'
import { touchedBy } from './touched'

export function undoRows(): CommandExtension[] {
  const path = workspace.active?.path
  if (!path) return []
  return touchedBy(path).map((agent) => ({
    id: `agent-undo:${agent.id}`,
    touches: 'note',
    agents: 'reader',
    label: `Undo edits by ${agent.name}`,
    run: () => void pressLoaded(() => import('./late')).then((docs) => docs.undoSomeIn(agent, path, null)),
  }))
}

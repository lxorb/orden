import { type CommandExtension, onceLoaded, pressLoaded } from '@orden/contracts'
import { workspace } from '../../workspace/src/api'
import { touchedBy } from './touched'

const late = onceLoaded(() => import('./late'))
export function undoRows(): CommandExtension[] {
  const path = workspace.active?.path
  if (!path) return []
  return touchedBy(path).map((agent) => ({
    id: `agent-undo:${agent.id}`,
    touches: 'note',
    agents: 'reader',
    label: `Undo edits by ${agent.name}`,
    run: () => void pressLoaded(late).then((docs) => docs.undoSomeIn(agent, path, null)),
  }))
}

import type { CommandExtension } from '@orden/contracts'
import type { protection } from '../../protect/src/api'
import type { workspace } from '../../workspace/src/api'

export function keptFromAgents(
  { id, touches }: Pick<CommandExtension, 'id' | 'touches'>,
  may: Pick<typeof protection, 'agentsMay' | 'agentsMayAllOf'>,
  { active, activeSpace }: Pick<typeof workspace, 'active' | 'activeSpace'>,
): string | null {
  if ((touches === 'note' || touches === 'note-and-space') && !may.agentsMay(active?.path)) {
    return `${id} acts on the note in front, which is protected: the reader has to choose Let agents read in its menu`
  }
  if (touches === 'everywhere' && !may.agentsMayAllOf()) return `${id} reaches notes that are protected from agents`
  if ((touches === 'space' || touches === 'note-and-space') && !may.agentsMayAllOf(activeSpace?.root)) {
    return `${id} reaches notes in this space that are protected from agents`
  }
  return null
}

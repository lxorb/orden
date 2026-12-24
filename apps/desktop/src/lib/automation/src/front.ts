import type { AgentScope } from '@orden/contracts'
import type { protection } from '../../protect/src/api'
import type { workspace } from '../../workspace/src/api'

export interface Touched {
  scope: AgentScope | null
  front?: true
  space?: true
  everywhere?: true
}
const WORDS: Touched = { scope: 'notes.write', front: true }
const PLACE: Touched = { scope: 'tree', front: true }
const UNDOING: Touched = { scope: 'tree', space: true, everywhere: true }
const READERS: Touched = { scope: null, front: true }
const TOUCHED = new Map<string, Touched>([
  ['ai-block', WORDS],
  ['convert-syntax', WORDS],
  ['extract-selection', WORDS],
  ['merge-into', WORDS],
  ['page-break', WORDS],
  ['picture', WORDS],
  ['reformat', WORDS],
  ['save', WORDS],
  ['split-at-caret', WORDS],
  ['archive', PLACE],
  ['move-note', PLACE],
  ['move-to-space', PLACE],
  ['rename', PLACE],
  ['convert-website-notes', { scope: 'tree', space: true }],
  ['dictate', READERS],
  ['photo', READERS],
  ['record', READERS],
  ['redo-file', UNDOING],
  ['undo-file', UNDOING],
])
export const isExport = (id: string): boolean => id.startsWith('export-')
export function touchedBy(id: string): Touched | null {
  if (isExport(id)) return { scope: 'notes.read', front: true, space: true }
  if (id.startsWith('agent-undo:')) return READERS
  return TOUCHED.get(id) ?? (/^(edit|format|paragraph)\./.test(id) ? WORDS : null)
}
export function keptFromAgents(
  id: string,
  may: Pick<typeof protection, 'agentsMay' | 'agentsMayAllOf'>,
  { active, activeSpace }: Pick<typeof workspace, 'active' | 'activeSpace'>,
): string | null {
  const touched = touchedBy(id)
  if (touched?.front && !may.agentsMay(active?.path)) {
    return `${id} acts on the note in front, which is protected: the reader has to choose Let agents read in its menu`
  }
  if (touched?.everywhere && !may.agentsMayAllOf()) return `${id} reaches notes that are protected from agents`
  if (touched?.space && !may.agentsMayAllOf(activeSpace?.root)) {
    return `${id} reaches notes in this space that are protected from agents`
  }
  return null
}

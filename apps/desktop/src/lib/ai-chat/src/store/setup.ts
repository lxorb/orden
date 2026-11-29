import { type ProviderKind, ai, type Engine, type Thread } from '../../../ai-providers/src/api'
import { engineFor, type Setup } from '../chat/engine'
import { instructionsFor } from '../commands/instructions'
import { CITING, cites } from './citations'
import { standingInstructions } from './standing.svelte'

const told = new Map<string, string>()
export async function instructionsOf(thread: Thread): Promise<string> {
  const commands = await instructionsFor(thread).catch(() => '')
  const standing = standingInstructions()
  const said = [
    ...(standing ? [standing] : []),
    ...(commands.trim() ? [commands] : []),
    ...(cites(thread.turns) ? [CITING] : []),
  ]
  const words = said.join('\n\n')
  told.set(thread.id, words)
  return words
}
const setup: Setup = {
  provider: (id) => ai.provider(id),
  instructions: instructionsOf,
}
export function instructionsSent(thread: string): string {
  return told.get(thread) ?? ''
}
export async function engineOf(kind: ProviderKind): Promise<Engine> {
  return await engineFor(kind, setup)
}

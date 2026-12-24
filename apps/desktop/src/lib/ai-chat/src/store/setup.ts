import { type ProviderKind, ai, type Engine, isLocal, type Thread } from '../../../ai-providers/src/api'
import { opencodeOn } from '../../../gates/src/api'
import { createApiEngine } from '../chat/engine'
import { watching } from '../chat/sends'
import type { Setup } from '../chat/writing'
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
async function made(name: string): Promise<Engine> {
  if (name === 'api') return createApiEngine(setup)
  if (name === 'claude-code' || name === 'codex')
    return (await import('../local/engine')).createLocalEngine(name, setup)
  if (name !== 'opencode') throw new Error('That provider is not set up yet.')
  const [{ createOpenCodeEngine }, { openCodeWiring }, { openCodeAgents }] = await Promise.all([
    import('../opencode/engine'),
    import('../opencode/wiring'),
    import('../opencode/agents.svelte'),
  ])
  return createOpenCodeEngine(setup, await openCodeWiring(), (thread) => openCodeAgents.of(thread.id))
}
const engines = new Map<string, Promise<Engine>>()
export function engineOf(kind: ProviderKind): Promise<Engine> {
  const name = opencodeOn() ? 'opencode' : isLocal(kind) ? kind : 'api'
  const held = engines.get(name)
  if (held) return held
  const engine = made(name).then(watching)
  engines.set(name, engine)
  engine.catch(() => engines.delete(name))
  return engine
}

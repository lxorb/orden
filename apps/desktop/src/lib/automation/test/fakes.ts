import { vi } from 'vitest'
import type { AgentEvent } from '../../agent-protocol/src/api'
import { stopHeard } from '../src/life'

const hearing = new Set<(event: AgentEvent) => void>()
export const hearAgents = vi.fn((on: (event: AgentEvent) => void) => {
  hearing.add(on)
  return Promise.resolve(() => void hearing.delete(on))
})
export function tellAgents(event: AgentEvent): void {
  stopHeard(event)
  for (const on of [...hearing]) on(event)
}

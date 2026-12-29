import type { Ask } from '../../agent-protocol/src/api'

export interface Worn {
  agent: string
  colour: string
  stopped: boolean
}
export type TabAct = 'stop' | 'resume'
class AgentMarks {
  on = $state.raw<Record<string, Worn>>({})
  heard = $state(false)
  opened = $state.raw<Record<string, string>>({})
  open = $state<string | null>(null)
  asks = $state.raw<readonly Ask[]>([])
  takeovers = $state.raw<Record<string, { id: string; reason: string }>>({})
  holding = false
  act: ((tab: string, what: TabAct) => void) | null = null
  hide: (() => Promise<boolean>) | null = null
}
export const agentMarks = new AgentMarks()

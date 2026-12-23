import { invoke } from '../../../platform/src/api'
import { AGENT_EVENT, type AgentEvent, type Grant, type Minted } from '../../../agent-protocol/src/api'

export interface AgentsCrate {
  read(): Promise<Grant[]>
  write(was: Grant, now: Grant | null): Promise<Grant[]>
  mint(name: string): Promise<Minted>
  days(): Promise<string[]>
  day(day: string): Promise<unknown[]>
  clear(agent: string | null): Promise<void>
  program(): Promise<string | null>
  hear(on: (event: AgentEvent) => void): Promise<() => void>
}
export const tauriCrate: AgentsCrate = {
  read: () => invoke('agents_read'),
  write: (was, now) => invoke('agents_write', { was, now }),
  mint: (name) => invoke('agents_mint', { name }),
  days: () => invoke('agents_log_days'),
  day: (day) => invoke('agents_log', { day }),
  clear: (agent) => invoke('agents_log_clear', { agent }),
  program: () => invoke<string>('mcp_program').catch(() => null),
  hear: async (on) => {
    const { listen } = await import('@tauri-apps/api/event')
    return listen<AgentEvent>(AGENT_EVENT, ({ payload }) => on(payload))
  },
}

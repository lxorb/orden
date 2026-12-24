import { pressLoaded } from '@orden/contracts'
import { isString, Kept, recordOf } from '../../../platform/src/api'

export const FIRST_AGENT = 'build'
interface AgentRow {
  name: string
  description: string
}
const BUILT_IN: AgentRow[] = [
  { name: 'build', description: 'Works on your notes with the tools you allow' },
  { name: 'plan', description: 'Reads and plans, changes nothing' },
]
class OpenCodeAgents {
  private readonly chosen = new Kept('orden:opencode-agents', (saved) => recordOf(saved, isString))
  rows = $state.raw<AgentRow[]>(BUILT_IN)
  of(thread: string): string {
    return this.chosen.value[thread] ?? FIRST_AGENT
  }
  choose(thread: string, name: string): void {
    this.chosen.change((chosen) => ({ ...chosen, [thread]: name }))
  }
  async load(): Promise<void> {
    const { opencode } = await pressLoaded(() => import('../../../opencode-client/src/api'))
    const listed = await opencode.agents().catch(() => null)
    if (!listed) return
    const shown = listed.filter((one) => one.mode !== 'subagent' && !one.hidden)
    if (shown.length) this.rows = shown.map((one) => ({ name: one.name, description: one.description ?? '' }))
  }
}
export const openCodeAgents = new OpenCodeAgents()
export const agentName = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1)

import { onceLoaded, pressLoaded } from '@orden/contracts'
import { isString, Kept, recordOf } from '../../../platform/src/api'

const client = onceLoaded(() => import('../../../opencode-client/src/api'))
export const FIRST_AGENT = 'build'
interface AgentRow {
  name: string
  description: string
}
const BUILT_IN: AgentRow[] = [{ name: FIRST_AGENT, description: 'Works on your notes with the tools you allow' }]
class OpenCodeAgents {
  private readonly chosen = new Kept('orden:opencode-agents', (saved) => recordOf(saved, isString))
  rows = $state.raw<AgentRow[]>(BUILT_IN)
  of(thread: string): string {
    const chosen = this.chosen.value[thread]
    return chosen === undefined || chosen === 'plan' ? FIRST_AGENT : chosen
  }
  choose(thread: string, name: string): void {
    this.chosen.change((chosen) => ({ ...chosen, [thread]: name }))
  }
  async load(): Promise<void> {
    const { opencode } = await pressLoaded(client)
    const listed = await opencode.agents().catch(() => null)
    if (!listed) return
    const shown = listed.filter((one) => one.mode !== 'subagent' && !one.hidden)
    if (shown.length) this.rows = shown.map((one) => ({ name: one.name, description: one.description ?? '' }))
  }
}
export const openCodeAgents = new OpenCodeAgents()
export const agentName = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1)

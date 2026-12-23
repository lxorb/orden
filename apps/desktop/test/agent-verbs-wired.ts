import { registerAgentTabKind, registerAgentVerbs, registerTabKind } from '@orden/contracts'
import { agentVerbTables } from '../src/lib/agent-verb-table'

const terminal = () => import('../src/lib/terminal/src/api')
const terminalAgent = async () => (await terminal()).terminalAgent()
for (const load of agentVerbTables) registerAgentVerbs(load)
registerAgentTabKind('terminal', async () => (await terminalAgent()).terminalTabs)
registerAgentTabKind('online', async () => (await terminalAgent()).onlineTabs)
registerTabKind('terminal', async () => (await terminal()).terminalTabKind())

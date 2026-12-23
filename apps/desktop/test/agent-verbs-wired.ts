import { registerAgentTabKind, registerAgentVerbs, registerTabKind } from '@orden/contracts'

const terminal = () => import('../src/lib/terminal/src/api')
const terminalAgent = async () => (await terminal()).terminalAgent()
registerAgentVerbs(async () => (await import('../src/lib/agent-verb-table')).everyAgentVerb())
registerAgentTabKind('terminal', async () => (await terminalAgent()).terminalTabs)
registerAgentTabKind('online', async () => (await terminalAgent()).onlineTabs)
registerTabKind('terminal', async () => (await terminal()).terminalTabKind())

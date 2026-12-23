import type { AgentVerb } from '@orden/contracts'
import type { WindowVerb } from './agent-protocol/src/api'

export async function everyAgentVerb() {
  const [host, explorer, chats, terminal, time] = await Promise.all([
    import('./agent-host/src/api').then((one) => one.hostVerbs),
    import('./explorer/src/api').then((one) => one.explorerVerbs()),
    import('./chats-client/src/api').then((one) => one.chatVerbs()),
    import('./terminal/src/api').then((one) => one.terminalAgent()).then((one) => one.terminalVerbs),
    import('./time/src/api').then((one) => one.timeAgentVerbs()),
  ])
  return { ...host, ...explorer, ...chats, ...terminal, ...time } satisfies Record<WindowVerb, AgentVerb>
}

import type { WindowVerb } from './agent-protocol/src/api'

const tables = [
  async () => (await import('./agent-host/src/api')).hostVerbs,
  async () => (await import('./explorer/src/api')).explorerVerbs(),
  async () => (await import('./chats-client/src/api')).chatVerbs(),
  async () => (await (await import('./terminal/src/api')).terminalAgent()).terminalVerbs,
  async () => (await import('./time/src/api')).timeAgentVerbs(),
]
type Table = (typeof tables)[number]
type Answered<T> = T extends () => Promise<infer Verbs> ? keyof Verbs : never
type Unanswered = Exclude<WindowVerb, Answered<Table>>
export const agentVerbTables: [Unanswered] extends [never] ? readonly Table[] : { unanswered: Unanswered } = tables

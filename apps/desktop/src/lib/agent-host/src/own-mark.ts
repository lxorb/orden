import type { Call } from '../../agent-verbs/src/api'
import { wroteWithAi } from '../../history/src/api'

export function markOwn({ caller: { agent } }: Call, where: () => string | null) {
  if (agent) wroteWithAi(where, agent.builtIn ? agent.name.replace(/^Orden /, '') : agent.name)
}

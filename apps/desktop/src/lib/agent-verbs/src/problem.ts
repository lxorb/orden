import { AgentError } from '@orden/bases/agent-error'
import { type AgentAnswer, agentRefusal as refusal } from '@orden/contracts'
import { DocError } from '../../agent-docs/src/api'
import { Refused } from '../../reader-verbs/src/api'

export class Unapproved extends Error {
  constructor(
    readonly approval: string,
    readonly summary: string,
  ) {
    super(summary)
  }
}
export function answerOf(error: unknown): AgentAnswer {
  if (error instanceof Unapproved) {
    return { ok: true, status: 'needs_approval', approval: error.approval, summary: error.summary }
  }
  if (error instanceof Refused || error instanceof DocError || error instanceof AgentError) {
    return refusal(error.code, error.message)
  }
  return refusal('failed', error instanceof Error ? error.message : String(error))
}
export { type Code, Refused } from '../../reader-verbs/src/api'

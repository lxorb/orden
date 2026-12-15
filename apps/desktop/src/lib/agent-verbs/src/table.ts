import { type AgentAnswer, type AgentVerb, type AgentVerbs, aliasedArgs } from '@orden/contracts'
import { agentArguments } from '../../agent-protocol/src/api'
import type { Call } from './call'
import { answerOf, Refused } from './problem'
import { keepingView } from './view'

export type Verb = (call: Call) => AgentAnswer | Promise<AgentAnswer>
function ran(verb: Verb): AgentVerb {
  return (name, sent, caller, deadline) =>
    keepingView(name, async () => {
      try {
        const aliased = aliasedArgs(name, sent)
        const checked = caller.agent ? await agentArguments(name, aliased) : { args: aliased }
        if ('refused' in checked) throw new Refused(checked.code, checked.refused)
        const { args } = checked
        return await verb(deadline ? { verb: name, args, caller, deadline } : { verb: name, args, caller })
      } catch (error) {
        return answerOf(error)
      }
    })
}
export function verbsOf(table: Readonly<Record<string, Verb>>): AgentVerbs {
  return Object.fromEntries(Object.entries(table).map(([name, verb]) => [name, ran(verb)]))
}
export function gatedBy(on: () => boolean, what: string, verb: Verb): Verb {
  return (call) => {
    if (!on()) throw new Refused('not_granted', `${what} turned off; the reader turns it on in Settings, Experimental`)
    return verb(call)
  }
}

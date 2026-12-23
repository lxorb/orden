import { type AgentAnswer, type AgentVerb, aliasedArgs } from '@orden/contracts'
import { agentArguments, type WindowVerb } from '../../agent-protocol/src/api'
import type { Call } from './call'
import { answerOf, Refused } from './problem'
import { keepingView } from './view'

export type Verb = (call: Call) => AgentAnswer | Promise<AgentAnswer>
function ran(verb: Verb): AgentVerb {
  return (name, sent, caller, deadline) =>
    keepingView(name, async () => {
      try {
        const aliased = aliasedArgs(name, sent)
        const checked = caller.agent ? agentArguments(name, aliased) : { args: aliased }
        if ('refused' in checked) throw new Refused(checked.code, checked.refused)
        const { args } = checked
        return await verb(deadline ? { verb: name, args, caller, deadline } : { verb: name, args, caller })
      } catch (error) {
        return answerOf(error)
      }
    })
}
export function verbsOf<Name extends WindowVerb>(table: Readonly<Record<Name, Verb>>) {
  const verbs = Object.entries<Verb>(table).map(([name, verb]) => [name, ran(verb)])
  return Object.fromEntries(verbs) as Readonly<Record<Name, AgentVerb>>
}
export function gatedBy(on: () => boolean, what: string, verb: Verb): Verb {
  return (call) => {
    if (!on()) throw new Refused('not_granted', `${what} turned off; the reader turns it on in Settings, Experimental`)
    return verb(call)
  }
}

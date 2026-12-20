import { type AgentAnswer, holds } from '../../automation/src/api'
import { helperRun } from '../../ai-chat/src/api'
import { type Mode, modeOfGrant } from '../../ai-providers/src/api'
import type { AgentScope as Scope } from '@orden/contracts'
import { type Call, done, answerOf, Refused } from '../../agent-verbs/src/api'

const BUILT_IN: readonly Scope[] = [
  'context',
  'notes.read',
  'notes.write',
  'chats.read',
  'chats.write',
  'tree',
  'workspace',
  'workspace.focus',
  'browser',
  'browser.reader',
  'browser.network',
  'terminal',
  'agents',
]
function reachesAsFar(call: Call): void {
  const agent = call.caller.agent
  if (!agent || agent.builtIn) return
  const whole =
    agent.spaces === 'all' &&
    BUILT_IN.every((one) => holds(call.caller, one)) &&
    Object.values(agent.sites).every((rule) => rule === 'allow')
  if (!whole) {
    throw new Refused(
      'not_granted',
      'a helper reaches every space and scope of the built-in agent, and this agent’s grant is narrower',
    )
  }
}
function modeOf(call: Call): Mode {
  const caller = call.caller
  if (!caller.agent) return 'auto'
  if (!caller.agent.builtIn) return modeOfGrant(caller.agent.mode)
  if (caller.chat) return caller.chat.mode
  throw new Refused('not_granted', 'the mode of the chat that asked is not known, so no helper was started')
}
function threadOf(call: Call): string | null {
  return 'thread' in call.caller ? (call.caller.thread ?? null) : null
}
function askerOf(call: Call) {
  const agent = call.caller.agent
  const mode = modeOf(call)
  const thread = threadOf(call)
  const chat = 'chat' in call.caller ? call.caller.chat : undefined
  return {
    thread,
    mode,
    ...(chat?.without ? { without: chat.without } : {}),
    ...(chat?.only ? { only: chat.only } : {}),
    ...(chat?.space ? { space: chat.space } : {}),
    ...(agent ? { reach: agent } : {}),
  }
}
async function answered(
  ask: (helpers: Awaited<ReturnType<typeof helperRun>>) => Promise<unknown>,
): Promise<AgentAnswer> {
  const said = await ask(await helperRun())
  if (typeof said === 'object' && said !== null && 'refused' in said) {
    const code = 'late' in said && said.late === true ? 'timeout' : 'bad_arguments'
    return answerOf(new Refused(code, String(said.refused)))
  }
  return done(said)
}
export async function runAgent(call: Call): Promise<AgentAnswer> {
  reachesAsFar(call)
  return await answered((helpers) => helpers.runAgent(call.args, askerOf(call), call.deadline))
}
export async function agentResult(call: Call): Promise<AgentAnswer> {
  reachesAsFar(call)
  return await answered((helpers) => helpers.agentResult(call.args, threadOf(call), call.deadline))
}

import { type AgentAnswer, agentRefusal as refusal } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { fullPermissions, threadSpaceOf } from '../../automation/src/api'
import { invoke } from '../../platform/src/api'
import { actOf, type Category } from '../../agent-protocol/src/api'
import { workspace } from '../../workspace/src/api'
import { type Call, maybe } from './call'
import { Refused } from './problem'

export function readersOwn(call: Call, why: string): void {
  if (!fullPermissions(call.caller.agent)) throw new Refused('by_hand', why)
}
function keyOf(call: Call): string {
  return `${actOf(call.verb, call.args)}:${account.user?.id ?? ''}:${JSON.stringify(ordered(call.args))}`
}
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered)
  if (typeof value !== 'object' || value === null) return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, ordered(record[key])]),
  )
}
function meant(call: Call, summary: string, site?: string): string {
  const id = maybe(call, 'tab')
  const tab = id === null ? undefined : workspace.tabs.find((one) => one.id === id)
  const space = maybe(call, 'space') ?? threadSpaceOf(call.caller) ?? workspace.activeSpace?.id
  return JSON.stringify([summary, site, space, tab?.path])
}
export async function asked(
  call: Call,
  category: Category | null,
  summary: string,
  site?: string,
  quietly: Category = 'writing',
): Promise<AgentAnswer | null> {
  const caller = call.caller
  if (caller.agent === null || fullPermissions(caller.agent)) return null
  const agent = caller.agent
  const about = category ?? (agent.mode === 'confirm' ? quietly : null)
  if (about === null) return null
  const said = await invoke<unknown>('agents_ask', {
    agent: agent.id,
    category: about,
    summary,
    verb: actOf(call.verb, call.args),
    key: keyOf(call) + meant(call, summary, site),
    ...(site ? { site } : {}),
    ...(caller.thread ? { thread: caller.thread } : {}),
    call: caller.call,
  }).catch((error: unknown) => ({ status: 'error', code: 'failed', message: String(error) }))
  return answered(said)
}
export function answered(said: unknown): AgentAnswer | null {
  const record = typeof said === 'object' && said !== null ? (said as Record<string, unknown>) : {}
  const words = (key: string) => (typeof record[key] === 'string' ? record[key] : '')
  if (record.status === 'ok') return null
  if (record.status === 'needs_approval' && words('approval')) {
    return {
      ok: true,
      status: 'needs_approval',
      approval: words('approval'),
      summary: words('summary'),
    }
  }
  return refusal(words('code') || 'denied', words('message') || 'the reader was not asked')
}

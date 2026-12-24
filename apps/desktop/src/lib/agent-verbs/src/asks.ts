import { account } from '../../accounts/src/api'
import { fullPermissions, threadSpaceOf } from '../../automation/src/api'
import { invoke, isRecord } from '../../platform/src/api'
import { actOf, type Category } from '../../agent-protocol/src/api'
import { workspace } from '../../workspace/src/api'
import { type Call, inTime, maybe } from './call'
import { type Code, Refused } from '../../reader-verbs/src/api'
import { Unapproved } from './problem'

export function readersOwn(call: Call, why: string): void {
  if (!fullPermissions(call.caller.agent)) throw new Refused('by_hand', why)
}
function keyOf(call: Call): string {
  return `${actOf(call.verb, call.args)}:${account.user?.id ?? ''}:${JSON.stringify(ordered(call.args))}`
}
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered)
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, ordered(value[key])]),
  )
}
function meant(call: Call, summary: string, site?: string): string {
  const id = maybe(call, 'tab')
  const tab = id === null ? undefined : workspace.tabs.find((one) => one.id === id)
  const space = maybe(call, 'space') ?? threadSpaceOf(call.caller)
  return JSON.stringify([summary, site, space ?? [workspace.activeSpace?.id], tab?.path])
}
export async function askCrate(command: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const said = await invoke<unknown>(command, args).catch((error: unknown) => {
    throw new Refused('failed', String(error))
  })
  const answer = isRecord(said) ? said : {}
  const words = (key: string) => (typeof answer[key] === 'string' ? answer[key] : '')
  if (answer.status === 'ok') return isRecord(answer.result) ? answer.result : {}
  if (answer.status === 'needs_approval' && words('approval')) {
    throw new Unapproved(words('approval'), words('summary'))
  }
  throw new Refused((words('code') || 'denied') as Code, words('message') || 'the reader was not asked')
}
async function askedFor(
  call: Call,
  category: Category | null,
  summary: string,
  site: string | undefined,
  quietly: Category,
): Promise<void> {
  const caller = call.caller
  if (caller.agent === null || fullPermissions(caller.agent)) return
  const about = category ?? (caller.agent.mode === 'confirm' ? quietly : null)
  if (about === null) return
  await askCrate('agents_ask', {
    call: caller.call,
    category: about,
    summary,
    verb: actOf(call.verb, call.args),
    key: keyOf(call) + meant(call, summary, site),
    ...(site ? { site } : {}),
  })
}
export async function permitted(
  call: Call,
  category: Category | null,
  summary: string,
  site?: string,
  quietly: Category = 'writing',
): Promise<void> {
  await askedFor(call, category, summary, site, quietly)
  inTime(call, 'it was done')
}

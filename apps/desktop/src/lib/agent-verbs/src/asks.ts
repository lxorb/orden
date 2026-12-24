import type { VerbsAnswer } from '../../crate/src/api'
import { account } from '../../accounts/src/api'
import { callOf, fullPermissions, threadSpaceOf } from '../../automation/src/api'
import { invoke, isRecord } from '../../platform/src/api'
import { actOf, type Category } from '../../agent-protocol/src/api'
import { workspace } from '../../workspace/src/api'
import { type Call, inTime, maybe } from './call'
import { Refused } from '../../reader-verbs/src/api'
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
export async function askCrate(asked: Promise<VerbsAnswer>): Promise<Record<string, unknown>> {
  const answer = await asked.catch((error: unknown) => {
    throw new Refused('failed', String(error))
  })
  if (answer.status === 'ok') return isRecord(answer.result) ? answer.result : {}
  if (answer.status === 'needs_approval') throw new Unapproved(answer.approval, answer.summary)
  throw new Refused(answer.code, answer.message)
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
  await askCrate(
    invoke('agents_ask', {
      call: callOf(caller),
      category: about,
      summary,
      verb: actOf(call.verb, call.args),
      key: keyOf(call) + meant(call, summary, site),
      ...(site ? { site } : {}),
    }),
  )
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

import { type AgentAnswer, type AgentCaller as Caller, type AgentScope as Scope, overWhy } from '@orden/contracts'
import { holds, said, type Said, words, yes } from '../../automation/src/api'
import type { Agent as Writer } from '../../agent-docs/src/api'
import { Refused } from '../../reader-verbs/src/api'

export interface Call {
  verb: string
  args: Said
  caller: Caller
  over: AbortSignal
}
export function need(call: Call, name: string): string {
  const value = said(call.args, name)
  if (value === null) throw new Refused('bad_arguments', `say ${name}`)
  return value
}
const LONGEST_QUERY = 1000
export function short(name: string, value: string): string {
  if (value.length > LONGEST_QUERY) {
    throw new Refused('bad_arguments', `${name} is at most ${LONGEST_QUERY} characters`)
  }
  return value
}
export function maybe(call: Call, name: string): string | null {
  return said(call.args, name)
}
export function oneOf<T extends string>(name: string, said: string, choices: readonly T[]): T {
  const found = choices.find((one) => one === said)
  if (found === undefined) throw new Refused('bad_arguments', `${name} is one of ${choices.join(', ')}`)
  return found
}
export function text(call: Call, name: string): string | null {
  return words(call.args, name)
}
export function flag(call: Call, name: string): boolean {
  return yes(call.args, name)
}
export function count(call: Call, name: string, fallback: number, most: number): number {
  const sent = call.args[name]
  const value = sent === null ? Number.NaN : Number(sent)
  if (!Number.isFinite(value)) return fallback
  return Math.min(Math.max(1, Math.floor(value)), most)
}
export function done(result: unknown, untrusted?: string | null): AgentAnswer {
  return untrusted ? { ok: true, status: 'ok', result, untrusted } : { ok: true, status: 'ok', result }
}
export function overBefore({ over }: Call, before: string): Refused {
  const { code, why } = overWhy(over)
  return new Refused(code, `${why} before ${before}, so nothing was done`)
}
export function inTime(call: Call, before: string): void {
  if (call.over.aborted) throw overBefore(call, before)
}
export function overAfter({ over }: Call, done: string): Refused {
  const { code, why } = overWhy(over)
  return new Refused(code, `${why}: ${done}`)
}
export function threadOf({ caller }: Call): string | null {
  return caller.agent === null ? null : (caller.thread ?? null)
}
export function writerOf(call: Call): Writer {
  const caller = call.caller
  if (!caller.agent) return { id: 'cli', name: 'orden' }
  const { id, name } = caller.agent
  return caller.thread ? { id, name, thread: caller.thread } : { id, name }
}
export function needScope(call: Call, scope: Scope, why: string): void {
  if (!holds(call.caller, scope)) {
    throw new Refused('not_granted', `${why} needs ${scope}, which this agent was not granted`)
  }
}

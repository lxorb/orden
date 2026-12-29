import { type OverWhy, overWhy } from '@orden/contracts'
import { covers, fullPermissions, siteNamed, siteRule, strictnessOf } from '../../../automation/src/api'
import { workspace } from '../../../workspace/src/api'
import { invoke, isDesktop } from '../../../platform/src/api'
import { isEffort, type Mode, present, text as textIn, type Thread, usable, ai } from '../../../ai-providers/src/api'
import { answerFor, type Helper, helpers, stateOf } from './helpers.svelte'
import { atMost } from '../chat/stopping'
import { turns } from '../chat/turns.svelte'
import type { Offered } from './route'
import { agentOf } from '../review/changes'

export const WAIT = 20_000
const LISTING = 10_000
export interface Reach {
  id?: string
  scopes: readonly string[]
  spaces: 'all' | readonly string[]
  sites: Readonly<Record<string, string>>
  programs: readonly string[]
  scripts?: readonly string[]
  mode?: string
  asks?: Readonly<Record<string, boolean>>
  always?: Readonly<Record<string, readonly string[]>>
}
export interface Asker {
  thread: string | null
  mode: Mode
  without?: readonly string[]
  only?: readonly string[]
  space?: string
  reach?: Reach
}
export interface Held extends Reach {
  id: string
}
async function grants(): Promise<Held[] | null> {
  if (!isDesktop) return []
  const state = await invoke('agents_state').catch(() => null)
  return state?.agents ?? null
}
const grantOf = (all: readonly Held[], provider: string) => all.find((one) => one.id === agentOf(provider)) ?? null
const SUPERVISION: Readonly<Record<string, number>> = { autonomous: 0, unsupervised: 1, confirm: 2 }
const strictnessAt = (sites: Reach['sites'], host: string) => strictnessOf(siteRule(sites, host)?.rule ?? null)
const supervision = (grant: Reach) => SUPERVISION[grant.mode ?? 'unsupervised'] ?? 0
const asksAbout = (grant: Reach, category: string) => !fullPermissions(grant) && grant.asks?.[category] !== false
function sitesWithin(helper: Reach, parent: Reach): boolean {
  const hosts = [...Object.keys(helper.sites), ...Object.keys(parent.sites)].map(siteNamed)
  return hosts.every((host) => strictnessAt(helper.sites, host) >= strictnessAt(parent.sites, host))
}
function asksWithin(helper: Reach, parent: Reach): boolean {
  const categories = [...Object.keys(helper.asks ?? {}), ...Object.keys(parent.asks ?? {})]
  const always = Object.entries(helper.always ?? {}).every(([site, categories]) =>
    categories.every((one) => parent.always?.[site]?.includes(one) === true),
  )
  return always && categories.every((one) => !asksAbout(parent, one) || asksAbout(helper, one))
}
function inside(helper: Reach, parent: Reach): boolean {
  const spaces =
    parent.spaces === 'all' || (helper.spaces !== 'all' && helper.spaces.every((one) => parent.spaces.includes(one)))
  const held =
    fullPermissions(parent) ||
    (helper.scopes.every((one) => parent.scopes.includes(one)) &&
      helper.programs.every((one) => parent.programs.includes(one)) &&
      (helper.scripts ?? []).every((script) => (parent.scripts ?? []).some((one) => covers(one, siteNamed(script)))))
  return (
    spaces &&
    held &&
    supervision(helper) >= supervision(parent) &&
    sitesWithin(helper, parent) &&
    asksWithin(helper, parent)
  )
}
export function offeredWithin(
  listed: readonly Offered[],
  reach: Reach | null,
  parent: string | null,
  all: readonly Held[] | null,
): Offered[] {
  if (!reach) return [...listed]
  const kept = all?.find((one) => one.id === reach.id)
  const asker = kept ? { ...kept, ...present({ mode: reach.mode }) } : reach
  return listed.filter(({ provider }) => {
    if (provider.id === parent) return true
    const theirs = all === null ? null : grantOf(all, provider.id)
    return theirs !== null && inside(theirs, asker)
  })
}
export type Answered =
  | {
      agent: string
      state: ReturnType<typeof stateOf>
      provider: string
      model: string
      answer?: string
      error?: string
    }
  | { refused: string; code?: OverWhy['code'] }
function said(helper: Helper): Answered {
  const { ended } = helper
  return {
    agent: helper.id,
    state: stateOf(helper),
    provider: helper.provider,
    model: helper.model,
    ...(ended ? { answer: answerFor(helper) } : {}),
    ...(ended?.error ? { error: ended.error } : {}),
  }
}
const first = (...words: (string | undefined)[]): string => words.find(Boolean) ?? ''
const word = (args: Record<string, unknown>, name: string): string => textIn(args[name]).trim()
class Over extends Error {
  constructor(readonly by: OverWhy) {
    super(`${by.why} before the helper was started; nothing was started`)
  }
}
function inTime(over: AbortSignal | undefined): void {
  if (over?.aborted) throw new Over(overWhy(over))
}
async function offered(over: AbortSignal | undefined): Promise<Offered[]> {
  inTime(over)
  const { chat } = await import('../store/chat.svelte')
  const usableOnes = ai.providers.filter(usable)
  const listed = await Promise.all(
    usableOnes.map(async (provider) => ({
      provider,
      models: await atMost(LISTING, chat.loadModels(provider), [], over),
    })),
  )
  inTime(over)
  return listed
}
function startingIn(told: string | undefined): string | undefined {
  if (told !== undefined) return told
  return workspace.activeSpace?.id
}
export async function runAgent(args: Record<string, unknown>, asker: Asker, over?: AbortSignal): Promise<Answered> {
  const { turn } = turns.of(asker.thread ?? '')
  const prompt = word(args, 'prompt')
  if (!prompt) return { refused: 'say prompt: the whole task, as the helper should read it' }
  const { chat } = await import('../store/chat.svelte')
  const parent = asker.thread ? chat.threadOf(asker.thread) : null
  const told = parent ? undefined : asker.space
  if (told !== undefined && !workspace.spaces.some((one) => one.id === told)) {
    return { refused: `there is no space "${told}" in this window` }
  }
  const space = parent ? parent.space : startingIn(told)
  if (!space) return { refused: 'open a space first' }
  const type = word(args, 'subagent_type')
  const notes = await import('../commands/found')
  const root = notes.rootOfSpace(space)
  const profile = type && root ? await notes.foundNamed('agent', type, root) : null
  if (type && !profile) return { refused: `there is no agent profile called "${type}"` }
  const instructions = await notes.wordsOf(profile)
  const all = await grants()
  const reach = asker.reach ?? (parent && all ? grantOf(all, parent.provider) : null)
  if (parent && !asker.reach && isDesktop && !(fullPermissions(reach) || reach?.scopes.includes('agents'))) {
    return { refused: 'this agent may not run helpers: its grant does not hold agents' }
  }
  const effort = first(word(args, 'effort'), profile?.effort)
  const started = await helpers
    .start(
      {
        parent,
        turn,
        space,
        prompt,
        description: word(args, 'description'),
        model: first(word(args, 'model'), profile?.model),
        mode: parent?.mode ?? asker.mode,
        ...present({ asking: asker.thread, without: asker.without, only: asker.only, instructions }),
        ...(isEffort(effort) ? { effort } : {}),
      },
      {
        offered: async () => offeredWithin(await offered(over), reach, parent?.provider ?? null, all),
        run: (thread: Thread, text: string) => {
          chat.adopt(thread)
          return chat.turn(thread, text)
        },
      },
    )
    .catch((error: unknown) => {
      if (error instanceof Over) return { refused: error.message, code: error.by.code }
      throw error
    })
  if ('refused' in started) return started
  const now = await helpers.wait(started.id, WAIT, over)
  return said(now ?? started)
}
export async function agentResult(
  args: Record<string, unknown>,
  asking: string | null,
  over?: AbortSignal,
): Promise<Answered> {
  const id = word(args, 'agent')
  const theirs = id && helpers.get(id)?.parent === asking
  const now = theirs ? await helpers.wait(id, WAIT, over) : null
  return now ? said(now) : { refused: `there is no helper called "${id}"` }
}
export async function helperHere(name: string, args: Record<string, unknown>, asker: Asker): Promise<Answered> {
  let answered = name === 'run_agent' ? await runAgent(args, asker) : await agentResult(args, asker.thread)
  while (!('refused' in answered) && answered.state === 'running') {
    answered = await agentResult({ agent: answered.agent }, asker.thread)
  }
  return answered
}
export function answerText(answered: Answered): string {
  if ('refused' in answered) return answered.refused
  const who = `helper ${answered.agent} (${answered.model || answered.provider})`
  switch (answered.state) {
    case 'running':
      return `${who} is still working. Call agent_result with agent "${answered.agent}" to wait for its answer.`
    case 'done':
      return first(answered.answer, `${who} finished without a word.`)
    case 'stopped':
      return `${who} was stopped${answered.answer ? `. What it said so far:\n\n${answered.answer}` : '.'}`
    case 'failed':
      return `${who} failed: ${answered.error ?? 'it did not answer'}`
  }
}

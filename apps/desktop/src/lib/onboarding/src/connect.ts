import { message } from '../../ui-kit/src/api'
import type { Account } from '../../ai-providers/src/api'
import type { LocalKind, ProviderKind } from '../../ai-providers/src/api'
import { unawaited } from '@orden/contracts'
import { isDesktop, openExternal } from '../../platform/src/api'
import type { Compatible, Plan } from './catalog'
import type { KeyedKind } from './flow'

export type Connecting =
  { state: 'in'; id: string } | { state: 'waiting'; id: string } | { state: 'failed'; said: string }
const LOCAL: Partial<Record<Plan, LocalKind>> = { claude: 'claude-code', gemini: 'gemini-cli' }
const INSTALL: Record<LocalKind, string> = {
  'claude-code': 'https://code.claude.com/docs/en/setup',
  codex: 'https://developers.openai.com/codex/cli',
  'gemini-cli': 'https://geminicli.com/docs/get-started/installation/',
}
export function signInKind(plan: Plan): ProviderKind | null {
  if (!isDesktop) return null
  if (plan === 'chatgpt') return 'chatgpt'
  if (plan === 'claude' && !__CLAUDE_CODE__) return null
  return LOCAL[plan] ?? null
}
async function accountOf(kind: ProviderKind): Promise<{ account: Account; made: boolean }> {
  const { ai } = await import('../../ai-providers/src/api')
  const held = ai.accounts.find((one) => one.kind === kind)
  if (held) return { account: held, made: false }
  const made = ai.add(kind)
  await ai.written()
  return { account: ai.accounts.find((one) => one.id === made.id) ?? made, made: true }
}
async function withModel(account: Account): Promise<void> {
  const { listModels, firstModel, ai } = await import('../../ai-providers/src/api')
  const first = firstModel(account.kind, await listModels(account))
  const now = ai.accounts.find((one) => one.id === account.id)
  if (now && !now.model && first) ai.update(account.id, { model: first })
}
export function failed(error: unknown, fallback: string): Connecting {
  return { state: 'failed', said: message(error, fallback) }
}
const refused = (said: string): Connecting => ({ state: 'failed', said })
export async function signInWith(plan: Plan): Promise<Connecting> {
  const kind = signInKind(plan)
  if (!kind) return refused('Could not sign in.')
  const { ai, chatgptPlan, localCli } = await import('../../ai-providers/src/api')
  if (kind === 'chatgpt') {
    try {
      await (await chatgptPlan()).signInToPlan()
      const { account } = await accountOf('chatgpt')
      unawaited(withModel(account).catch(() => undefined))
      return { state: 'in', id: account.id }
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error)
      return failed(said === 'stopped' || said === 'timed out' ? null : new Error(said), 'Could not sign in.')
    }
  }
  const { plans, signIn } = await localCli()
  const local = kind as LocalKind
  const { account, made } = await accountOf(local)
  const standing = await plans.check({ id: account.id, kind: local })
  if (standing.state === 'in') return { state: 'in', id: account.id }
  const program = standing.state === 'missing' ? null : standing.program
  if (!program) unawaited(openExternal(INSTALL[local]))
  else if (await signIn({ id: account.id, kind: local }, program).catch(() => false)) {
    plans.watch({ id: account.id, kind: local })
    return { state: 'waiting', id: account.id }
  }
  if (made) ai.remove(account.id)
  return refused(program ? 'Could not sign in.' : 'Not installed')
}
async function keyed(account: Account, typed: string, made: boolean): Promise<Connecting> {
  const { ai, forgetKey, readSecret, writeKey } = await import('../../ai-providers/src/api')
  let before: string | null = null
  try {
    if (!made) before = await readSecret(account.id)
  } catch (error) {
    return failed(error, 'That key could not be saved.')
  }
  try {
    await writeKey(account.id, typed, true)
    await withModel(account)
    await writeKey(account.id, typed)
    return { state: 'in', id: account.id }
  } catch (error) {
    if (made) {
      await forgetKey(account.id, true).catch(() => undefined)
      ai.remove(account.id)
    } else if (before) await writeKey(account.id, before).catch(() => undefined)
    else await forgetKey(account.id, true).catch(() => undefined)
    return failed(error, 'That key could not be saved.')
  }
}
export async function connectKey(kind: KeyedKind, typed: string): Promise<Connecting> {
  const { account, made } = await accountOf(kind)
  return keyed(account, typed, made)
}
export async function connectCompatible(provider: Compatible, typed: string): Promise<Connecting> {
  const { ai } = await import('../../ai-providers/src/api')
  const made = ai.add('compatible')
  ai.update(made.id, { name: provider.name, baseUrl: provider.baseUrl ?? '' })
  await ai.written()
  const account = ai.accounts.find((one) => one.id === made.id) ?? made
  if (provider.keyed) return keyed(account, typed, true)
  try {
    await withModel(account)
    return { state: 'in', id: account.id }
  } catch (error) {
    ai.remove(account.id)
    return failed(error, 'Could not read the models.')
  }
}

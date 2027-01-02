import { settingsWindow } from '@orden/contracts'
import { message } from '../../../ui-kit/src/api'
import { isLocal, KINDS, type Provider, type Thread } from '../../../ai-providers/src/api'
import { errorText } from '../chat/transcript'
import { filled } from '../chat/usage'
import { tokens } from '../store/numbers'
import { engineOf } from '../store/setup'
import { setupStanding } from '../store/whole.svelte'
import type { Panel } from './types'

const NO_PROVIDER = 'Add an AI provider in Settings first.'
const rows = (pairs: Record<string, string | null | undefined>): string =>
  Object.entries(pairs)
    .filter(([, value]) => value)
    .map(([word, value]) => `${word}: ${value ?? ''}`)
    .join('\n')
const providers = () => import('../../../ai-providers/src/api')
async function planOf({ id, kind }: Provider) {
  if (!isLocal(kind) && kind !== 'chatgpt') return null
  return await (await providers()).localCli.plans.check({ id, kind })
}
export async function status(provider: Provider | null, thread: Thread | null): Promise<string> {
  if (!provider) return NO_PROVIDER
  const now = await planOf(provider)
  const local = isLocal(provider.kind)
  const signedOut = now && (!local || now.state === 'out') ? 'Signed out' : null
  return rows({
    Provider: [...new Set([KINDS[provider.kind].name, provider.name])].join(', '),
    Model: [thread?.model ?? provider.model, thread?.effort].filter(Boolean).join(', '),
    Mode: thread?.mode,
    Account: [local && now?.plan, now?.account ?? signedOut].filter(Boolean).join(', '),
    Agents: `Orden ${provider.name}`,
    Setup: provider.kind === 'claude-code' ? await setupStanding(thread?.space) : null,
    Version: __APP_VERSION__,
  })
}
export async function usage(panel: Panel, thread: Thread): Promise<void> {
  const { provider } = panel
  const { ai, localCli, UNREAD, usage } = await providers()
  const limits = provider ? await usage.look(provider, true) : []
  const account = ai.accounts.length > 1 ? ai.accounts.find((one) => one.id === provider?.id) : null
  if (account) await planOf(account)
  const { spent } = thread
  const { window } = thread.usage
  const said = rows({
    Limits: limits ? null : UNREAD,
    Account: account && [...new Set([KINDS[account.kind].name, localCli.labelOf(account)])].join(', '),
    'This thread': spent && `↑ ${tokens(spent.input)} ↓ ${tokens(spent.output)}`,
    Window: window ? `${tokens(filled(thread.usage))} / ${tokens(window)}` : null,
    Cost: spent?.cost === undefined ? null : `$${spent.cost.toFixed(4)}`,
  })
  panel.line(thread, said || (limits?.length ? '' : '∅'), 'command', limits?.length ? { limits: [...limits] } : {})
}
export async function doctor(provider: Provider | null): Promise<string> {
  if (!provider) return NO_PROVIDER
  const now = isLocal(provider.kind) ? await planOf(provider) : null
  const models = await engineOf(provider.kind)
    .then((engine) => engine.models(provider))
    .then(
      (found) => `✓ ${found.length}`,
      (error: unknown) => `✕ ${errorText(error)}`,
    )
  return rows({
    Provider: KINDS[provider.kind].name,
    Program: now && (now.program ?? 'Not installed'),
    'Signed in': now && (now.state === 'in' ? '✓' : now.state === 'out' ? '✕' : '?'),
    Address: now ? null : provider.baseUrl,
    Models: models,
  })
}
export async function sign(provider: Provider | null, out: boolean): Promise<string> {
  const { chatgptPlan, localCli } = await providers()
  if (provider?.kind === 'chatgpt') {
    const { signInToPlan, signOutOfPlan, signInTrouble } = await chatgptPlan()
    const trouble = out ? (error: unknown) => message(error, 'Could not sign out.') : signInTrouble
    return await (out ? signOutOfPlan : signInToPlan)(provider.id).then(() => '', trouble)
  }
  const account = provider && isLocal(provider.kind) ? { id: provider.id, kind: provider.kind } : null
  const program = account && (localCli.plans.of(account.id).program ?? (await localCli.plans.check(account)).program)
  if (!program) {
    settingsWindow().show('ai')
    return ''
  }
  await localCli.signIn(account, program, out)
  localCli.plans.watch(account)
  return ''
}

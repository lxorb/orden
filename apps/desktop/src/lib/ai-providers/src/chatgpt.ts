import { invoke } from '../../platform/src/api'
import { keepLogin } from './keys'
import { limitSentence } from './local/trouble'
import { plans } from './local/status.svelte'
import { LOGIN, type Provider } from './providers'
import { ai } from './store.svelte'
import { freshLogin, nameIn } from './vault/shelf'

export const USAGE = 'https://chatgpt.com/codex/settings/usage'
const NAME = 'ChatGPT'
export async function signInToPlan(id?: string): Promise<string> {
  const { owner } = ai
  const login = id ? await ai.login(id) : freshLogin('chatgpt')
  await invoke('chatgpt_sign_in', { name: nameIn(login) })
  const its = await keepLogin(owner, login, id)
  if (ai.logins[its] !== login) throw new Error('stopped')
  await plans.check({ id: its, kind: 'chatgpt' })
  return its
}
export async function withLogin(provider: Provider): Promise<Provider> {
  return { ...provider, [LOGIN]: provider[LOGIN] ?? (await ai.login(provider.id)) }
}
export async function signOutOfPlan(id: string): Promise<void> {
  await invoke('chatgpt_sign_out', { name: nameIn(await ai.login(id)) })
  await plans.check({ id, kind: 'chatgpt' })
}
export async function planToken({ [LOGIN]: login = '' }: Provider): Promise<string> {
  try {
    return await invoke<string>('chatgpt_token', { name: nameIn(login) })
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error)
    if (said === 'signed out') {
      plans.signedOut(login)
      throw new Error(`Sign in to ${NAME} first.`, { cause: error })
    }
    throw new Error(said, { cause: error })
  }
}
function codeIn(body: unknown): string {
  if (typeof body !== 'object' || body === null) return ''
  const error = (body as { error?: unknown }).error
  if (typeof error !== 'object' || error === null) return ''
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}
export function planRefusal({ [LOGIN]: login = '' }: Provider, status: number, body: unknown): string | null {
  const code = codeIn(body)
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) {
    const limit = { state: 'reached', until: null, untilWords: null } as const
    plans.heard(login, limit)
    return limitSentence(NAME, limit)
  }
  if (code === 'subscription_sharing_invalid_user' || status === 401) {
    plans.signedOut(login)
    return `Sign in to ${NAME} first.`
  }
  if (code === 'subscription_sharing_user_not_eligible') {
    return 'This ChatGPT plan cannot be used here.'
  }
  if (code === 'subscription_sharing_usage_unavailable' || code === 'subscription_sharing_user_unavailable') {
    return 'ChatGPT is not answering right now. Try again in a moment.'
  }
  return null
}

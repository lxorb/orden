import { invoke } from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'
import { keepLogin } from './keys'
import { REACHED } from './local/heard'
import { plans } from './local/status.svelte'
import { limitSentence } from './local/trouble'
import { LOGIN, type SignedIn } from './providers'
import { reason, record, text } from './read'
import { ai } from './store.svelte'
import { freshLogin, nameIn } from './vault/shelf'

const kind = 'chatgpt'
const SIGN_IN = 'Sign in to ChatGPT first.'
const UNSIGNED = 'Could not sign in.'
const LATER = 'ChatGPT is not answering right now. Try again in a moment.'
const REFUSALS: Record<string, string> = {
  subscription_sharing_user_not_eligible: 'This ChatGPT plan cannot be used here.',
  subscription_sharing_usage_unavailable: LATER,
  subscription_sharing_user_unavailable: LATER,
}
export async function signInToPlan(id?: string): Promise<string> {
  const { owner } = ai
  const login = id ? await ai.login(id) : freshLogin(kind)
  await invoke('chatgpt_sign_in', { name: nameIn(login) })
  const its = await keepLogin(owner, login, id)
  if (ai.logins[its] !== login) throw new Error('stopped')
  await plans.check({ id: its, kind })
  return its
}
export function signInTrouble(error: unknown): string {
  const said = reason(error)
  if (said === 'stopped') return ''
  return said === 'timed out' ? UNSIGNED : message(new Error(said), UNSIGNED)
}
export async function signOutOfPlan(id: string): Promise<void> {
  await invoke('chatgpt_sign_out', { name: nameIn(await ai.login(id)) })
  await plans.check({ id, kind })
}
export async function planToken({ [LOGIN]: login }: SignedIn): Promise<string> {
  try {
    return await invoke<string>('chatgpt_token', { name: nameIn(login) })
  } catch (error) {
    const said = reason(error)
    if (said === 'signed out') plans.signedOut(login)
    throw new Error(said === 'signed out' ? SIGN_IN : said, { cause: error })
  }
}
export function planRefusal({ [LOGIN]: login }: SignedIn, status: number, body: unknown): string | null {
  const code = text(record(record(body).error).code)
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) {
    plans.heard(login, REACHED)
    return limitSentence(kind, REACHED)
  }
  if (code === 'subscription_sharing_invalid_user' || status === 401) {
    plans.signedOut(login)
    return SIGN_IN
  }
  return REFUSALS[code] ?? null
}

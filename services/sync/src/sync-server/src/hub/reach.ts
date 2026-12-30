import { askObject, erasedOf, inRounds } from '../objects'
import type { Env } from '../types'

export type HubAsk =
  | 'join'
  | 'changed'
  | 'poke'
  | 'signedout'
  | 'erase'
  | 'machine'
  | 'terms'
  | 'chat'
  | 'chats'
  | 'push'
  | 'ai'
  | 'pass'
  | 'settings'
  | 'me'
  | 'pad'
export const PUSH_WAITS = 202
export const HUB_AWAY = 'sync is not answering - try again'
export async function askHub(
  env: Env,
  id: string,
  ask: HubAsk,
  headers: Record<string, string> = {},
): Promise<Response | null> {
  const asked = { ...headers, 'x-orden-hub': ask }
  return await askObject(env.HUB, id, () => new Request(`https://hub.invalid/${ask}`, { headers: asked }))
}
export async function eraseHubs(env: Env, ids: readonly string[]): Promise<string[]> {
  return await erasedOf(env.HUB, ids, (id) => askHub(env, id, 'erase'))
}
export async function tellHubs(
  env: Env,
  ids: readonly string[],
  ask: HubAsk,
  headers?: Record<string, string>,
): Promise<boolean> {
  const answers = await inRounds(ids, (id) => askHub(env, id, ask, headers))
  return answers.every((one) => one !== null)
}

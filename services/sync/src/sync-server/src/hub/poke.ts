import type { Context } from 'hono'
import type { Env } from '../types'
import { guestIsIn } from '../under'
import { askHub, tellHubs } from './reach'

const REACHING = `select user_id as id from spaces where id = ?1
  union select u.id from space_members m join users u on u.email = m.email where m.space_id = ?1
  union select g.guest_id from guest_members g where g.space_id = ?1 and ${guestIsIn('g')}`
type Later = Pick<ExecutionContext, 'waitUntil'>
export function pokeSpace(env: Env, later: Later, spaceId: string, seq: number, from?: string): Promise<void> {
  if (env.HUB) later.waitUntil(poking(env, spaceId, seq, from ?? ''))
  return Promise.resolve()
}
export async function pokeNow(env: Env, spaceId: string, seq: number, from?: string): Promise<void> {
  if (env.HUB) await poking(env, spaceId, seq, from ?? '')
}
export function laterOf(context: Context): Later {
  try {
    return context.executionCtx
  } catch {
    return { waitUntil: (work) => void work }
  }
}
export async function pokeFor(env: Env, spaceId: string, seq: number, from = ''): Promise<() => Promise<void>> {
  const { results } = await env.DB.prepare(REACHING).bind(spaceId).all<{ id: string }>()
  const ids = results.map((one) => one.id)
  return () =>
    tellHubs(env, ids, 'poke', { 'x-orden-space': spaceId, 'x-orden-seq': String(seq), 'x-orden-from': from })
}
const poking = (env: Env, spaceId: string, seq: number, from: string) =>
  askHub(env, `space:${spaceId}`, 'changed', {
    'x-orden-space': spaceId,
    'x-orden-seq': String(seq),
    'x-orden-from': from,
  })

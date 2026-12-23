import type { Env } from '../types'
import { sendApns } from './apns'
import { sendFcm } from './fcm'

export type Delivery = 'sent' | 'gone' | 'failed' | 'busy' | 'off'
export const PUSH_KINDS = ['fcm', 'apns'] as const
export const PUSH_APPS = ['orden', 'notes', 'track', 'todo', 'chat'] as const
type PushApp = (typeof PUSH_APPS)[number]
export interface Target {
  id: string
  user_id: string
  kind: (typeof PUSH_KINDS)[number]
  token: string
  zone: string | null
  app: PushApp
}
export interface Message {
  kind: 'reminder' | 'chat'
  id: string
  title: string
  body: string
  fields: Record<string, string>
}
export function configured(env: Env) {
  return {
    fcm: !!env.FCM_SERVICE_ACCOUNT,
    apns: !!(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_TOPIC),
  }
}
function toPhone(env: Env, target: Target, message: Message, options: { now: number; fetch: typeof fetch }) {
  if (!env.FCM_SERVICE_ACCOUNT) return 'off'
  const { kind, id, title, body, fields } = message
  return sendFcm(target.token, { kind, id, title, body, ...fields }, env.FCM_SERVICE_ACCOUNT, {
    ...options,
    ...(env.FCM_ORIGIN ? { origin: env.FCM_ORIGIN } : {}),
  })
}
function toIPhone(env: Env, target: Target, message: Message, options: { now: number; fetch: typeof fetch }) {
  const topic = target.app === 'chat' ? env.APNS_TOPIC_CHAT : env.APNS_TOPIC
  if (!env.APNS_KEY || !env.APNS_KEY_ID || !env.APNS_TEAM_ID || !topic) return 'off'
  const { id, title, body, fields } = message
  return sendApns(
    target.token,
    { title, body, id, ...(message.kind === 'chat' ? { category: 'orden.chat', fields } : {}) },
    {
      key: env.APNS_KEY,
      keyId: env.APNS_KEY_ID,
      teamId: env.APNS_TEAM_ID,
      topic,
      sandbox: env.APNS_SANDBOX === 'true',
    },
    options,
  )
}
const SENDERS: Readonly<Record<string, typeof toPhone | typeof toIPhone | undefined>> = { fcm: toPhone, apns: toIPhone }
export async function push(
  env: Env,
  target: Target,
  message: Message,
  now: number,
  send: typeof fetch = (input, init) => fetch(input, init),
): Promise<Delivery> {
  let delivery: Delivery
  try {
    delivery = (await SENDERS[target.kind]?.(env, target, message, { now, fetch: send })) ?? 'gone'
  } catch {
    delivery = 'busy'
  }
  if (delivery === 'gone') {
    await env.DB.prepare('delete from push_targets where id = ?').bind(target.id).run()
  } else if (delivery === 'failed' || delivery === 'busy') {
    await env.DB.prepare('update push_targets set failed_at = ? where id = ?').bind(now, target.id).run()
  }
  return delivery
}

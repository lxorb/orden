import type { Env } from './types'

const API = 'https://api.cloudflare.com/client/v4'
interface CustomHostname {
  id: string
  hostname: string
  status?: string
  ssl?: { status?: string; validation_errors?: { message?: string }[] } | null
  verification_errors?: string[]
}
interface Envelope<T> {
  success: boolean
  errors?: { code: number; message: string }[]
  result?: T | null
}
function access(env: Env): Access | null {
  return env.CF_API_TOKEN && env.CF_ZONE_ID ? { token: env.CF_API_TOKEN, zone: env.CF_ZONE_ID } : null
}
interface Access {
  token: string
  zone: string
}
async function request<T>(access: Access, method: string, path: string, body?: unknown): Promise<Envelope<T>> {
  const response = await fetch(`${API}/zones/${access.zone}/custom_hostnames${path}`, {
    method,
    headers: { authorization: `Bearer ${access.token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return await response.json<Envelope<T>>()
}
async function find(access: Access, domain: string): Promise<CustomHostname | null> {
  const listed = await request<CustomHostname[]>(access, 'GET', `?hostname=${encodeURIComponent(domain)}`)
  return listed.result?.find((one) => one.hostname === domain) ?? null
}
function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
export const DOMAIN = 'domains/'
async function released(reachable: Access, domain: string): Promise<boolean> {
  try {
    const found = await find(reachable, domain)
    return !found || (await request(reachable, 'DELETE', `/${found.id}`)).success
  } catch (error) {
    console.warn(`could not release ${domain}: ${reason(error)}`)
    return false
  }
}
export async function releaseDomain(env: Env, domain: string): Promise<void> {
  const reachable = access(env)
  if (!reachable || (await released(reachable, domain))) return
  await env.DB.prepare('insert or ignore into leftovers (what, since) values (?, ?)')
    .bind(DOMAIN + domain, Date.now())
    .run()
    .catch(() => undefined)
}
export async function releaseLeftDomains(env: Env, domains: readonly string[]): Promise<string[]> {
  const reachable = access(env)
  if (!reachable) return [...domains]
  const done: string[] = []
  for (const domain of domains) {
    const held = await env.DB.prepare('select 1 as one from spaces where blog_domain = ?').bind(domain).first()
    if (held || (await released(reachable, domain))) done.push(domain)
  }
  return done
}

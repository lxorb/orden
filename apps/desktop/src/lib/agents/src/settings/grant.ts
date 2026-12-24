import type { Category, Grant, Scope, SiteRule } from '../../../agent-protocol/src/api'

const NEEDS: Partial<Record<Scope, readonly [Scope, ...Scope[]]>> = {
  'notes.write': ['notes.read'],
  'chats.write': ['chats.read'],
  'workspace.focus': ['workspace'],
  'browser.network': ['browser', 'browser.reader'],
  'browser.script': ['browser', 'browser.reader'],
  'browser.storage': ['browser.reader'],
}
export const LIMITS = {
  tabs: { min: 1, max: 8, step: 1 },
  calls: { min: 60, max: 1200, step: 60 },
  navigations: { min: 10, max: 300, step: 10 },
  memory: { min: 0, max: 32768, step: 1024 },
} as const
export type Limit = keyof typeof LIMITS
export const LIMIT_NAMES: readonly Limit[] = ['tabs', 'calls', 'navigations', 'memory']
export function withScope(grant: Grant, scope: Scope, on: boolean): Grant {
  const others = grant.scopes.filter((one) => one !== scope)
  const scopes = on ? [...others, scope] : others
  const lacks = (one: Scope) => (NEEDS[one]?.some((need) => scopes.includes(need)) ? undefined : NEEDS[one]?.[0])
  const more = on ? lacks(scope) : scopes.find(lacks)
  return more ? withScope({ ...grant, scopes }, more, on) : { ...grant, scopes }
}
export const sidebars = (grant: Grant): boolean => grant.client.startsWith('Orden ')
export const withName = (grant: Grant, name: string): Grant => ({ ...grant, name: name.trim() || grant.name })
export function withLimit(grant: Grant, limit: Limit, value: number): Grant {
  const { min, max, step } = LIMITS[limit]
  const stepped = Math.round((value - min) / step) * step + min
  return { ...grant, limits: { ...grant.limits, [limit]: Math.min(max, Math.max(min, stepped)) } }
}
export function withEverySpace(grant: Grant, every: boolean, spaces: readonly string[]): Grant {
  return { ...grant, spaces: every ? 'all' : [...spaces] }
}
export function withSpace(grant: Grant, space: string, on: boolean): Grant {
  if (grant.spaces === 'all') return grant
  const rest = grant.spaces.filter((one) => one !== space)
  return { ...grant, spaces: on ? [...rest, space] : rest }
}
export const reaches = (grant: Grant, space: string): boolean => grant.spaces === 'all' || grant.spaces.includes(space)
export function withSite(grant: Grant, site: string, rule: SiteRule | null): Grant {
  const sites = Object.entries(grant.sites).filter(([one]) => one !== site)
  return { ...grant, sites: Object.fromEntries(rule === null ? sites : [...sites, [site, rule]]) }
}
export function withoutAlways(grant: Grant, site: string, category: Category): Grant {
  const always = Object.entries(grant.always).map(([one, kept]) => {
    return [one, one === site ? kept.filter((other) => other !== category) : kept] as const
  })
  return { ...grant, always: Object.fromEntries(always.filter(([, kept]) => kept.length)) }
}
export function withListed(grant: Grant, list: 'scripts' | 'programs', word: string, on: boolean): Grant {
  const trimmed = word.trim()
  const rest = grant[list].filter((one) => one !== trimmed)
  return { ...grant, [list]: on && trimmed ? [...rest, trimmed] : rest }
}
export function sitesOf(grant: Grant): { site: string; rule: SiteRule | null; always: Category[] }[] {
  const names = [...new Set([...Object.keys(grant.sites), ...Object.keys(grant.always)])].sort()
  return names.map((site) => ({ site, rule: grant.sites[site] ?? null, always: grant.always[site] ?? [] }))
}
export function trifecta({ scopes }: Grant): boolean {
  const reads = scopes.includes('notes.read') || scopes.includes('context')
  return reads && (scopes.includes('browser') || scopes.includes('browser.reader'))
}

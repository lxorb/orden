import { hostOf } from '@orden/scan/visits'

export function siteNamed(site: string): string {
  const bare = site
    .trim()
    .replace(/^(\*\.)+/, '')
    .replace(/\.+$/, '')
  return (hostOf(`http://${bare}/`) ?? bare)
    .replace(/\.+$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
}
export function covers(site: string, host: string): boolean {
  const named = siteNamed(site)
  return named !== '' && (host === named || host.endsWith(`.${named}`))
}
const STRICTNESS: Readonly<Record<string, number>> = { allow: 0, 'agent-store': 2, deny: 3 }
export const strictnessOf = (rule: string | null): number => (rule === null ? 1 : (STRICTNESS[rule] ?? 3))
export function siteRule(sites: Readonly<Record<string, string>>, host: string): { site: string; rule: string } | null {
  const [kept] = Object.entries(sites)
    .map(([site, rule]) => ({ site: siteNamed(site), rule }))
    .filter(({ site }) => covers(site, host))
    .sort((a, b) => b.site.length - a.site.length || strictnessOf(b.rule) - strictnessOf(a.rule))
  return kept ?? null
}

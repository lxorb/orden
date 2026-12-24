import { hostOf } from '@orden/scan/visits'

export function siteNamed(site: string): string {
  const bare = site
    .trim()
    .replace(/^(\*\.)+/, '')
    .replace(/\.+$/, '')
  return (hostOf(`http://${bare}/`) ?? bare).replace(/\.+$/, '').toLowerCase()
}
export function covers(site: string, host: string): boolean {
  const named = siteNamed(site)
  return named !== '' && (host === named || host.endsWith(`.${named}`))
}
export function siteRule(sites: Readonly<Record<string, string>>, host: string): [string, string] | null {
  return Object.entries(sites)
    .filter(([site]) => covers(site, host))
    .reduce<[string, string] | null>((most, one) => (most && most[0].length > one[0].length ? most : one), null)
}

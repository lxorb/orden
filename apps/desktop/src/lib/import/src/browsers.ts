import type { BrowserId } from '@orden/contracts'
import type { Arriving } from './run.svelte'
import { troubleOf } from './trouble'
import { fromBase64, invoke, isDesktop, quietly } from '../../platform/src/api'

export const BROWSER_NAMES: Record<BrowserId, string> = {
  safari: 'Safari',
  firefox: 'Firefox',
  chrome: 'Chrome',
  edge: 'Edge',
  brave: 'Brave',
  chromium: 'Chromium',
  vivaldi: 'Vivaldi',
  opera: 'Opera',
  'opera-gx': 'Opera GX',
  arc: 'Arc',
}
export const BROWSER_LOGOS: Record<BrowserId, string | null> = {
  safari: 'safari',
  firefox: 'firefox',
  chrome: 'googlechrome',
  edge: 'microsoftedge',
  brave: 'brave',
  chromium: null,
  vivaldi: 'vivaldi',
  opera: 'opera',
  'opera-gx': 'operagx',
  arc: 'arc',
}
export const ZEN_LOGO = 'zenbrowser'
export interface BrowserProfile {
  browser: BrowserId
  name: string
  path: string
  files: string[]
}
export interface FoundBrowser {
  browser: BrowserId
  name: string
  profiles: BrowserProfile[]
}
export async function foundBrowsers(): Promise<FoundBrowser[]> {
  if (!isDesktop) return []
  const found =
    await invoke<{ id: BrowserId; profiles: Omit<BrowserProfile, 'browser'>[] }[]>('browser_profiles').catch(quietly)
  return (found ?? [])
    .filter((one) => one.id in BROWSER_NAMES)
    .map((one) => ({
      browser: one.id,
      name: BROWSER_NAMES[one.id],
      profiles: one.profiles.map((profile) => ({ ...profile, browser: one.id })),
    }))
}
type Told = Pick<Arriving, 'failed'>
const noted = <T>({ failed }: Told, path: string, asked: Promise<T>): Promise<T | null> =>
  asked.catch((error: unknown) => {
    failed.push({ path, why: troubleOf(error, path) })
    return null
  })
export const browserFile = (told: Told, { browser, path }: BrowserProfile, file: string): Promise<Uint8Array | null> =>
  noted(told, file, invoke<string>('read_browser_file', { browser, profile: path, file }).then(fromBase64))
export const zenFile = (told: Told, profile: string, file: string): Promise<Uint8Array | null> =>
  noted(told, file, invoke<string>('read_zen_file', { profile, file }).then(fromBase64))
export const browserJson = (told: Told, file: string, command: string, profile: string): Promise<unknown> =>
  noted(
    told,
    file,
    invoke<string>(command, { profile }).then((said) => JSON.parse(said) as unknown),
  )
export const openAccess = () => invoke('open_full_disk_access').catch(quietly)

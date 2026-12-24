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
interface Listed {
  id: string
  profiles: Omit<BrowserProfile, 'browser'>[]
}
export async function listedBrowsers(): Promise<Listed[]> {
  if (!isDesktop) return []
  return (await invoke<Listed[]>('browser_profiles').catch(quietly)) ?? []
}
const known = (one: Listed): one is Listed & { id: BrowserId } => one.id in BROWSER_NAMES
export async function foundBrowsers(): Promise<FoundBrowser[]> {
  return (await listedBrowsers()).filter(known).map((one) => ({
    browser: one.id,
    name: BROWSER_NAMES[one.id],
    profiles: one.profiles.map((profile) => ({ ...profile, browser: one.id })),
  }))
}
type Told = Pick<Arriving, 'failed'>
const noted = <T>({ failed }: Told, path: string, asked: Promise<string>, read: (said: string) => T) =>
  asked
    .then((said) => {
      try {
        return read(said)
      } catch (cause) {
        throw new Error('Could not be read.', { cause })
      }
    })
    .catch((error: unknown) => {
      failed.push({ path, why: troubleOf(error, path) })
      return null
    })
type Bytes<T> = (bytes: Uint8Array) => T
interface Within {
  browser: string
  path: string
}
export const browserFile = <T>(told: Told, { browser, path }: Within, file: string, read: Bytes<T>) =>
  noted(told, file, invoke('read_browser_file', { browser, profile: path, file }), (said) => read(fromBase64(said)))
export const browserJson = (told: Told, file: string, command: string, args: Record<string, unknown>) =>
  noted(told, file, invoke(command, args), (said) => JSON.parse(said) as unknown)
export const openAccess = () => invoke('open_full_disk_access').catch(quietly)

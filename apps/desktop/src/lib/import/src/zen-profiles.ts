import { browserFile, browserJson, listedBrowsers } from './browsers'
import { invoke } from '../../platform/src/api'
import { mozJson } from './mozlz4'
import type { Arriving } from './run.svelte'
import type { Sidebar } from './sidebar'
import { readZenSession, withBookmarks } from './zen'

export interface ZenProfile {
  name: string
  path: string
  files: string[]
}
export async function zenProfiles(): Promise<ZenProfile[]> {
  return (await listedBrowsers()).find((one) => one.id === 'zen')?.profiles ?? []
}
export async function zenSession(profile: ZenProfile, told: Arriving): Promise<Sidebar> {
  const places = profile.files.includes('places.sqlite')
    ? await browserJson(told, 'places.sqlite', invoke('read_browser_places', { browser: 'zen', profile: profile.path }))
    : null
  const zen = { browser: 'zen', path: profile.path }
  for (const file of profile.files.filter((one) => one.includes('session'))) {
    const session = readZenSession(await browserFile(told, zen, file, mozJson), places)
    if (session) return withBookmarks(session, places)
  }
  throw new Error('Zen’s tabs could not be read.')
}

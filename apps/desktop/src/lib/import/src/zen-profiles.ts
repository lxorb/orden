import { fromBase64, invoke } from '../../platform/src/api'
import { browserJson, listedBrowsers } from './browsers'
import { mozJson } from './mozlz4'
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
export async function zenSession(profile: ZenProfile): Promise<Sidebar> {
  const places = profile.files.includes('places.sqlite')
    ? await browserJson('read_browser_places', { browser: 'zen', profile: profile.path })
    : null
  for (const file of profile.files.filter((one) => one.includes('session'))) {
    const said = await invoke<string>('read_browser_file', { browser: 'zen', profile: profile.path, file }).catch(
      () => null,
    )
    const session = readZenSession(said === null ? null : mozJson(fromBase64(said)), places)
    if (session) return withBookmarks(session, places)
  }
  throw new Error('Zen’s tabs could not be read.')
}

import { invoke, isDesktop, quietly } from '../../platform/src/api'
import { browserJson, zenFile } from './browsers'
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
  if (!isDesktop) return []
  return (await invoke<ZenProfile[]>('zen_profiles').catch(quietly)) ?? []
}
export async function zenSession(profile: ZenProfile, told: Arriving): Promise<Sidebar> {
  const places = profile.files.includes('places.sqlite')
    ? await browserJson(told, 'places.sqlite', 'read_zen_places', profile.path)
    : null
  for (const file of profile.files.filter((one) => one.includes('session'))) {
    const session = readZenSession(await zenFile(told, profile.path, file, mozJson), places)
    if (session) return withBookmarks(session, places)
  }
  throw new Error('Zen’s tabs could not be read.')
}

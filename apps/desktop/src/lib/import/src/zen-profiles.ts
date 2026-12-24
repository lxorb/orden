import { fromBase64, invoke, isDesktop } from '../../platform/src/api'
import { browserJson } from './browsers'
import { mozJson } from './mozlz4'
import type { Sidebar } from './sidebar'
import { readZenSession, withBookmarks } from './zen'

export interface ZenProfile {
  name: string
  path: string
  files: string[]
}
export async function zenProfiles(): Promise<ZenProfile[]> {
  if (!isDesktop) return []
  try {
    return await invoke<ZenProfile[]>('zen_profiles')
  } catch {
    return []
  }
}
export async function zenSession(profile: ZenProfile): Promise<Sidebar> {
  const places = profile.files.includes('places.sqlite')
    ? await browserJson('read_zen_places', { profile: profile.path })
    : null
  for (const file of profile.files.filter((one) => one.includes('session'))) {
    const said = await invoke<string>('read_zen_file', { profile: profile.path, file }).catch(() => null)
    const session = readZenSession(said === null ? null : mozJson(fromBase64(said)), places)
    if (session) return withBookmarks(session, places)
  }
  throw new Error('Zen’s tabs could not be read.')
}

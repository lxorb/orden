import type { Space } from '../../workspace/src/api'
import type { Arriving } from './run.svelte'
import { droppedLine, withMarks } from './browser-extras'
import { landSpaces } from './sidebar-landing'
import { zenSession, type ZenProfile } from './zen-profiles'
import { sidebarImport } from './sidebar-plan'

export async function landZen(profile: ZenProfile, told: Arriving): Promise<Space> {
  const sidebar = await withMarks(await zenSession(profile, told), 'zen', profile.path)
  const { spaces, lost } = sidebarImport(sidebar, new Date(), 'Containers stay in Zen')
  return landSpaces(spaces, [...lost, ...droppedLine(sidebar)], 'Zen’s tabs could not be read.', told)
}

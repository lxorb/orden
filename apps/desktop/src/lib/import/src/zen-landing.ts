import type { Space } from '../../workspace/src/api'
import type { Arriving } from './run.svelte'
import { droppedLine, withMarks } from './browser-extras'
import { landSpaces } from './sidebar-landing'
import { zenSession, type ZenProfile } from './zen-profiles'
import { zenImport } from './zen-plan'

export async function landZen(profile: ZenProfile, told: Arriving): Promise<Space> {
  const read = await zenSession(profile)
  const sidebar = await withMarks(read.sidebar, 'zen', profile.path)
  const { spaces, lost } = zenImport(sidebar, new Date())
  return landSpaces(spaces, [...lost, ...droppedLine(sidebar)], 'Zen’s tabs could not be read.', told)
}

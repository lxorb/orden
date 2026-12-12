import type { Reach } from '@orden/contracts'
import { holds, threadSpaceOf } from '../../automation/src/api'
import { foldedPath, insideSpace, reachedAt, relativeTo, spaceHolding } from '../../platform/src/api'
import { canWriteAt, reachedAs, reachedByOthersIn } from '../../sharing/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { type Call, maybe } from './call'
import { type Place, placeFor, reachable, reaches, Refused, seen } from '../../reader-verbs/src/api'

export function reachesSpace(call: Call, id: string | null): boolean {
  const agent = call.caller.agent
  if (agent === null || agent.spaces === 'all') return true
  return id !== null && reachable(call).some((one) => one.id === id)
}
export function homeOfTab(tab: Tab): string | null {
  if (tab.path === null) return tab.note.home ?? null
  return spaceHolding(workspace.spaces, tab.path)?.id ?? null
}
function pathInReach(call: Call, path: string): boolean {
  const home = spaceHolding(workspace.spaces, path)
  if (home) return reachesSpace(call, home.id)
  return holds(call.caller, 'files')
}
export const agentReach =
  (call: Call): Reach =>
  (path) =>
    foldedPath(path) === path && pathInReach(call, path) && seen(path)
export async function reachedOnDisk(call: Call, path: string, shown: string): Promise<string> {
  const real = await reachedAt(agentReach(call), path)
  if (real === null) throw new Refused('not_found', `there is no ${shown}`)
  return real
}
export function tabsInReach(call: Call): Tab[] {
  const agent = call.caller.agent
  if (agent === null) return workspace.tabs
  return workspace.tabs.filter((tab) => {
    if (tab.path !== null) return pathInReach(call, tab.path)
    const home = homeOfTab(tab)
    return home === null ? agent.spaces === 'all' : reachesSpace(call, home)
  })
}
export function frontInReach(call: Call): Tab | null {
  const front = workspace.active
  return front && tabsInReach(call).includes(front) ? front : null
}
export function placeOf(call: Call): Place {
  const named = maybe(call, 'space')
  if (named !== null) return placeFor(call, named)
  const id = threadSpaceOf(call.caller)
  if (!id) return placeFor(call, null)
  const home = workspace.spaces.find((one) => one.id === id)
  if (!home) throw new Refused('no_such_space', 'the space this thread works in is gone: say which space')
  if (!reaches(call, home)) {
    throw new Refused('no_such_space', 'say which space: list_spaces names the ones you reach')
  }
  return { space: home, open: home.id === workspace.activeSpace?.id }
}
export function sharedSource(place: Place, relative = ''): string | null {
  if (relative) return docSource({ path: onDisk(place, relative), shared: null })
  return reachedByOthersIn(place.space.root) ? `shared space ${place.space.name}` : null
}
export function docSource(doc: { path: string | null; shared: string | null }): string | null {
  if (doc.shared !== null) return 'note shared with you'
  const path = doc.path
  const how = reachedAs(path)
  const space = path === null ? undefined : spaceHolding(workspace.spaces, path)
  if (path === null || how === null || !space) return null
  return how === 'space' ? `shared space ${space.name}` : `shared note ${relativeTo(space.root, path)}`
}
export function onDisk(place: Place, relative: string): string {
  return insideSpace(place.space.root, relative)
}
export function writableAt(place: Place, path: string): void {
  if (!canWriteAt(path)) {
    throw new Refused('read_only', `${place.space.name} is shared with you to read`)
  }
}
export { judged, judgedForWriting, type Place, placeFor, reachable } from '../../reader-verbs/src/api'

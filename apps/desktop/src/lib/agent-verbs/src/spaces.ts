import { threadSpaceOf } from '../../automation/src/api'
import { insideSpace, notePath, relativeTo, spaceHolding } from '../../platform/src/api'
import { canWriteAt, canWriteWordsAt, reachedAs, reachedByOthersIn } from '../../sharing/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { type Call, maybe } from './call'
import {
  liesInReach,
  pathInReach,
  type Place,
  placeFor,
  reaches,
  reachesSpace,
  Refused,
} from '../../reader-verbs/src/api'

export function homeOfTab(tab: Tab): string | null {
  if (tab.path === null) return tab.note.home ?? null
  return spaceHolding(workspace.spaces, tab.path)?.id ?? null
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
export async function frontInReach(call: Call): Promise<Tab | null> {
  const front = workspace.active
  if (!front || !tabsInReach(call).includes(front)) return null
  return front.path === null || (await liesInReach(call, front.path)) ? front : null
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
export function markdownNote(path: string): string {
  const note = notePath(path)
  if (note === null) throw new Refused('bad_arguments', `${path} is not a markdown note`)
  return note
}
export const writableAt = (place: Place, path: string) => heldTo(canWriteAt, place, path)
export const wordsAt = (place: Place, path: string) => heldTo(canWriteWordsAt, place, path)
function heldTo(may: (path: string) => boolean, place: Place, path: string): void {
  if (!may(path)) {
    throw new Refused('read_only', `${place.space.name} is shared with you to read`)
  }
}

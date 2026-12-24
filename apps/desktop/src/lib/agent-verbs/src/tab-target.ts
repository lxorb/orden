import type { Tab } from '../../documents/src/api'
import { within } from '../../platform/src/api'
import type { TabKind } from '../../documents/src/api'
import { type Call, maybe, need } from './call'
import { type Place, placeFor, Refused } from '../../reader-verbs/src/api'
import { tabsInReach } from './spaces'

interface Named {
  tab: Tab
  place: Place
  relative: string | null
}
export function tabWithId(call: Call, id: string): Tab {
  const found = tabsInReach(call).find((one) => one.id === id)
  if (!found) throw new Refused('no_such_tab', `there is no tab ${id}: get_context lists them`)
  return found
}
export function namedTab(call: Call, kinds: readonly TabKind[], what: string): Named {
  const place = placeFor(call, null)
  const tab = tabWithId(call, need(call, 'tab'))
  if (!kinds.includes(tab.kind)) {
    throw new Refused('bad_arguments', `tab ${tab.id} is a ${tab.kind} tab, not ${what}`)
  }
  const relative = tab.path === null ? null : within(place.space.root, tab.path)
  if (relative !== null && relative !== '') tabsOwnSpace(call, tab, place)
  return { tab, place, relative: relative === '' ? null : relative }
}
export const byPath = (call: Call, place: Place, path: string): Call => ({
  ...call,
  args: { ...call.args, tab: null, path, space: place.space.id },
})
export function tabsOwnSpace(call: Call, tab: Tab, place: Place): void {
  const said = maybe(call, 'space')
  if (said === null || placeFor(call, said).space.id === place.space.id) return
  throw new Refused('bad_arguments', `tab ${tab.id} is in ${place.space.name}, not ${said}: name the tab alone`)
}

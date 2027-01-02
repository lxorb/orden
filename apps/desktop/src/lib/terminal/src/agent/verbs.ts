import type { AgentCaller, AgentSaid, AgentTabKind } from '@orden/contracts'
import { type Call, judged, maybe, onDisk, openedBy, placeFor, Refused, verbsOf } from '../../../agent-verbs/src/api'
import { workspace } from '../../../workspace/src/api'
import { openTerminal } from '../open'
import { shellRunning } from '../running'
import { shells } from '../shells.svelte'
import { agentFolder } from '../spec'
import { heldCall, listHeld } from './held'
import { listOnline, newOnline } from './online'
import { runTerminal } from './run'
import { readTerminal, terminalSelection, typeTerminal } from './tab'

export const terminalVerbs = verbsOf({
  run_terminal: runTerminal,
  read_terminal: async (call) => readTerminal(await heldCall(call)),
  type_terminal: async (call) => typeTerminal(await heldCall(call)),
})
function callOf(args: AgentSaid, caller: AgentCaller, over: AbortSignal): Call {
  return { verb: 'workspace_tabs', args, caller, over }
}
function hereFolder(): string | null {
  const roots = workspace.spaces.map((space) => space.root)
  return agentFolder(workspace.active?.path ?? null, workspace.activeSpace?.root ?? null, roots)
}
async function newTerminal(call: Call): Promise<string | null> {
  const list = await shells.ask()
  const named = maybe(call, 'shell')?.toLowerCase() ?? null
  const shell =
    named === null ? shells.chosen : list.find((one) => [one.id, one.name].some((word) => word.toLowerCase() === named))
  if (!shell) {
    const names = list.map((one) => one.name).join(', ')
    throw new Refused('bad_arguments', `there is no shell ${named ?? ''}: ${names}`)
  }
  const cwd = maybe(call, 'cwd')
  const place = cwd === null ? null : placeFor(call, null)
  const folder = place === null || cwd === null ? hereFolder() : onDisk(place, judged(place, cwd))
  const beside = workspace.activeTabId
  const tab = await openTerminal(shell.id, {
    folder,
    ...(beside ? { beside } : {}),
    activate: false,
  })
  return openedBy(call, tab)?.id ?? null
}
export const terminalTabs: AgentTabKind = {
  open: (...asked) => newTerminal(callOf(...asked)),
  list: (...asked) => listHeld(callOf(...asked)),
  running: (tab) => shellRunning(tab),
  selection: async (id, most) => {
    const tab = workspace.tabs.find((one) => one.id === id)
    return tab ? terminalSelection(tab, most) : null
  },
}
export const onlineTabs: AgentTabKind = {
  open: (...asked) => newOnline(callOf(...asked)),
  list: (...asked) => listOnline(callOf(...asked)),
}

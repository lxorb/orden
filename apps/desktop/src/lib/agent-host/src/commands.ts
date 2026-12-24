import { type AgentsMay, commandRowsLoaded, type DialogAnswer } from '@orden/contracts'
import { invoke } from '../../platform/src/api'
import { appCommands, type Command } from '../../commands/src/api'
import { callOf, keptFromAgents } from '../../automation/src/api'
import { protection } from '../../protect/src/api'
import { views } from '../../panes/src/api'
import { nothingLockedWaits } from './deleted'
import { readersView } from './reader-view'
import { workspace } from '../../workspace/src/api'
import type { Category } from '../../agent-protocol/src/api'
import {
  askCrate,
  type Call,
  done,
  frontInReach,
  inTime,
  maybe,
  need,
  needScope,
  permitted,
  readersOwn,
} from '../../agent-verbs/src/api'
import { agentReach, placeFor, readable, Refused } from '../../reader-verbs/src/api'

const CATEGORY: Partial<Record<AgentsMay, Category>> = { settings: 'settings', sharing: 'publishing' }
export async function runCommand(call: Call) {
  placeFor(call, null)
  const id = need(call, 'id')
  const reached = await frontInReach(call)
  if (workspace.active && workspace.active !== reached) {
    throw new Refused('no_such_space', `${id} acts on what is in front, which lies outside the spaces you reach`)
  }
  const front = frontNow()
  await commandRowsLoaded()
  sameFront(front, id)
  const found = appCommands(views.of(workspace.panes.focusedId)).find((one) => one.id === id)
  if (!found) throw new Refused('no_such_command', `there is no command called ${id}`)
  if (id.startsWith('protect.')) {
    throw new Refused('by_hand', `${id} is the reader's to press, whatever the agent may do`)
  }
  const { agents } = found
  const exports = agents === 'notes.read'
  if (found.ownWindow === true || found.byHand === true || agents === 'reader') {
    readersOwn(call, `${id} is the reader's to press`)
  }
  if (agents === 'view') readersView(call, id)
  if (agents === 'new-note') readersView(call, `${id} (workspace_tabs new makes one behind)`)
  const path = maybe(call, 'path')
  if (path === null && exports) readersOwn(call, `${id} opens a file dialog unless given a path`)
  const category = CATEGORY[agents] ?? null
  if (category) needScope(call, 'workspace', id)
  if (agents === 'notes.read' || agents === 'notes.write' || agents === 'tree') needScope(call, agents, id)
  if (path !== null && !exports) throw new Refused('bad_arguments', `${id} opens no file dialog to take a path`)
  if (found.touches === 'everywhere') await everySpaceInReach(call, id)
  if (found.disabled === true) throw new Refused('failed', `${id} cannot run just now`)
  await keptOut(call, found)
  const ofApp = category === 'settings' && id !== 'source'
  const on = ofApp ? call : { ...call, args: { ...call.args, tab: workspace.active?.id } }
  await permitted(on, category, found.label)
  sameFront(front, id)
  await keptOut(call, found)
  inTime(call, `${id} ran`)
  if (path === null) {
    found.run(undefined, agentReach(call))
    return done({ id, label: found.label })
  }
  return withPath(call, found, path)
}
function frontNow(): readonly unknown[] {
  const tab = workspace.active
  return [workspace.activeSpace?.id, tab?.id, tab?.note, tab?.path]
}
function sameFront(was: readonly unknown[], id: string): void {
  if (frontNow().some((one, at) => one !== was[at])) {
    throw new Refused('failed', `${id} did not run: what is in front changed while it waited`)
  }
}
async function keptOut(call: Call, found: Command): Promise<void> {
  const kept = keptFromAgents(found, protection, workspace)
  if (kept) throw new Refused('protected', kept)
  const note = workspace.active?.path
  if (note && found.agents.startsWith('notes.')) await readable(call, note, 'The note in front')
}
async function everySpaceInReach(call: Call, id: string): Promise<void> {
  const agent = call.caller.agent
  if (agent !== null && agent.spaces !== 'all') {
    throw new Refused('no_such_space', `${id} reaches every space, and you reach only some`)
  }
  await nothingLockedWaits(null)
}
async function withPath(call: Call, found: Command, path: string) {
  const { caller } = call
  const reach = async (write: boolean) => {
    if (caller.agent === null) return path
    const reached = await askCrate(invoke('agents_dialog_path', { call: callOf(caller), path, write }))
    return typeof reached.path === 'string' ? reached.path : null
  }
  let reaching = null as Promise<string | null> | null
  const answer: DialogAnswer = (write) => {
    reaching = reach(write)
    return reaching.catch(() => null)
  }
  const ended = await found.run(answer, agentReach(call))
  if (ended instanceof Error) throw new Refused('failed', ended.message)
  await reaching
  return done({ id: found.id, label: found.label, ...(reaching ? { path } : { path_unused: true }) })
}

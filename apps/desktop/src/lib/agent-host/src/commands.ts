import { commandRowsLoaded, type DialogAnswer } from '@orden/contracts'
import { appCommands, type Command } from '../../commands/src/api'
import { invoke } from '../../platform/src/api'
import { type AgentAnswer, isExport, keptFromAgents, NOTE_TREE, NOTE_WRITES, undoes } from '../../automation/src/api'
import { readable, seen } from '../../reader-verbs/src/api'
import { protection } from '../../protect/src/api'
import { views } from '../../panes/src/api'
import { nothingLockedWaits } from './deleted'
import { readersView } from './reader-view'
import { workspace } from '../../workspace/src/api'
import type { AgentScope as Scope } from '@orden/contracts'
import type { Category } from '../../agent-protocol/src/api'
import {
  asked,
  answered,
  readersOwn,
  type Call,
  done,
  maybe,
  need,
  needScope,
  Refused,
  frontInReach,
  agentReach,
  placeFor,
} from '../../agent-verbs/src/api'

const ASKS: Record<string, Category> = {
  share: 'publishing',
  'share-note': 'publishing',
  'window-frame': 'settings',
  'custom-css': 'settings',
  snippets: 'settings',
  source: 'settings',
  punctuation: 'settings',
  numbers: 'settings',
  'line-numbers': 'settings',
  rtl: 'settings',
  'equation-numbers': 'settings',
  wider: 'settings',
  narrower: 'settings',
  looser: 'settings',
  tighter: 'settings',
  'zoom-in': 'settings',
  'zoom-out': 'settings',
  'zoom-reset': 'settings',
}
const WINDOW = new Set(['new-window', 'close-window', 'update', 'logs', 'themes-folder'])
const SCREEN = new Set([
  'agents-panel',
  'always-on-top',
  'back',
  'close',
  'close-all',
  'close-pane',
  'close-right',
  'delete-layout',
  'deselect-all',
  'deselect-tab',
  'duplicate-tab',
  'focus-pane',
  'forward',
  'full-window',
  'fullscreen',
  'graph',
  'history',
  'move-tab-pane',
  'new',
  'new-website',
  'pin',
  'print',
  'random-note',
  'reading',
  'region-next',
  'region-previous',
  'reopen',
  'save-layout',
  'settings',
  'shortcuts',
  'space-next',
  'space-previous',
  'spaces',
  'split-down',
  'split-right',
  'stack-tabs',
  'tab-overview',
  'themes',
  'web-back',
  'web-find',
  'web-forward',
  'web-history',
  'web-reload',
  'web-stop',
])
const MAKES_NOTE = new Set([
  'new-canvas',
  'new-database',
  'new-from-template',
  'new-pages',
  'new-unique',
  'new-web-note',
])
const MAKES_SPACE = new Set(['space'])
const PANELS = new Set([
  'ask-panel',
  'files',
  'fold-list',
  'footnotes-panel',
  'hold-panel',
  'links-panel',
  'outline-panel',
  'quick-question',
  'reveal',
  'right-sidebar',
  'scratchpad',
  'search-space',
  'sidebar',
])
function movesTheView(id: string): boolean {
  return (
    SCREEN.has(id) || PANELS.has(id) || MAKES_NOTE.has(id) || MAKES_SPACE.has(id) || /^(view|space|layout)[.:]/.test(id)
  )
}
function scopesOf(id: string): readonly Scope[] | null {
  if (movesTheView(id)) return []
  if (isExport(id)) return ['notes.read']
  if (ASKS[id] || asksOfSetting(id)) return ['workspace']
  if (NOTE_TREE.has(id)) return ['tree']
  if (NOTE_WRITES.has(id) || /^(edit|format|paragraph)\./.test(id)) return ['notes.write']
  return null
}
function asksOfSetting(id: string): boolean {
  return /^(theme|scheme|accent):/.test(id)
}
export async function runCommand(call: Call): Promise<AgentAnswer> {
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
  if (found.ownWindow === true || found.byHand === true || WINDOW.has(id)) {
    readersOwn(call, `${id} is the reader's to press`)
  }
  if (movesTheView(id)) {
    readersView(call, `${id}${MAKES_NOTE.has(id) ? ' (workspace_tabs new makes one behind)' : ''}`)
  }
  const path = maybe(call, 'path')
  if (path === null && isExport(id)) readersOwn(call, `${id} opens a file dialog unless given a path`)
  const scopes = scopesOf(id)
  if (scopes === null) readersOwn(call, `${id} is the reader's to press`)
  for (const scope of scopes ?? []) needScope(call, scope, id)
  if (path !== null && !isExport(id)) throw new Refused('bad_arguments', `${id} opens no file dialog to take a path`)
  if (undoes(id)) await everySpaceInReach(call, id)
  if (found.disabled === true) throw new Refused('failed', `${id} cannot run just now`)
  await keptOut(call, id, scopes ?? [])
  const category = ASKS[id] ?? (asksOfSetting(id) ? 'settings' : null)
  const ofApp = category === 'settings' && id !== 'source'
  const on = ofApp ? call : { ...call, args: { ...call.args, tab: workspace.active?.id } }
  const question = await asked(on, category, found.label)
  if (question) return question
  sameFront(front, id)
  await keptOut(call, id, scopes ?? [])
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
async function keptOut(call: Call, id: string, scopes: readonly Scope[]): Promise<void> {
  const kept = keptFromAgents(id, {
    front: seen(workspace.active?.path ?? ''),
    space: protection.agentsMayAllOf(workspace.activeSpace?.root ?? ''),
    everywhere: protection.agentsMayAllOf(),
  })
  if (kept) throw new Refused('protected', kept)
  await reachesNothingShut(call, id, scopes)
}
async function everySpaceInReach(call: Call, id: string): Promise<void> {
  const agent = call.caller.agent
  if (agent !== null && agent.spaces !== 'all') {
    throw new Refused('no_such_space', `${id} reaches every space, and you reach only some`)
  }
  await nothingLockedWaits(null)
}
async function reachesNothingShut(call: Call, id: string, scopes: readonly Scope[]): Promise<void> {
  const note = workspace.active?.path
  const touches = isExport(id) || scopes.includes('notes.write')
  if (note && touches) await readable(call, note, 'The note in front')
}
async function withPath(call: Call, found: Command, path: string): Promise<AgentAnswer> {
  const { caller } = call
  let refusal: AgentAnswer | null | undefined
  const answer: DialogAnswer = async (write) => {
    if (caller.agent === null) {
      refusal = null
      return path
    }
    const said = await invoke<unknown>('agents_dialog_path', {
      agent: caller.agent.id,
      path,
      write,
      call: caller.call,
    }).catch((error: unknown) => ({ status: 'error', code: 'failed', message: String(error) }))
    refusal = answered(said)
    if (refusal !== null) return null
    const result = (said as { result?: { path?: unknown } }).result
    return typeof result?.path === 'string' ? result.path : null
  }
  const ended = await found.run(answer, agentReach(call))
  if (ended instanceof Error) throw new Refused('failed', ended.message)
  if (refusal === undefined) return done({ id: found.id, label: found.label, path_unused: true })
  return refusal ?? done({ id: found.id, label: found.label, path })
}

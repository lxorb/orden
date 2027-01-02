import { shownPath } from '@orden/markdown/shown'
import {
  agentTabKindLoaded,
  agentTabKindParts,
  portOf,
  tabKindLoaded,
  settingsWindow,
  webPages,
  type SettingsSectionId,
} from '@orden/contracts'
import { noteBehind, protection } from '../../protect/src/api'
import { folderOf, nameOf, relativeTo, samePath, within } from '../../platform/src/api'
import { isOnlineTab } from '../../online-terms/src/api'
import { paneToward, type Toward, views, viewShowing } from '../../panes/src/api'
import { isWebAddress } from '@orden/scan/web-address'
import { hostOf } from '@orden/scan/visits'
import { siteNamed, siteRule } from '../../automation/src/api'
import { apartOf } from '@orden/scan/shortcut'
import { agentMarks, workspace } from '../../workspace/src/api'
import { fileNamed, isDraft, isUnsaved, type Tab } from '../../documents/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { ACTIVE_FOR, type ReaderTab } from '../../agent-protocol/src/api'
import { TYPING, wholeText } from '../../agent-docs/src/api'
import {
  type Call,
  docSource,
  done,
  frontInReach,
  maybe,
  need,
  onDisk,
  oneOf,
  permitted,
  placeOf,
  sharedSource,
  tabsInReach,
  tabWithId,
  text,
  writableAt,
  writerOf,
} from '../../agent-verbs/src/api'
import {
  judged,
  judgedForWriting,
  type Place,
  placeFor,
  reachable,
  readable,
  Refused,
  seen,
} from '../../reader-verbs/src/api'
import { openFile, openPage, openUnsaved, readersView } from './reader-view'
import { blankOf } from './new-files'
import { markOwn } from './own-mark'
import { entryIn, moveFile } from './tree'
import { notes, whereIn } from './docs'

const LONGEST_SELECTION = 20_000
const OPS = ['list', 'open', 'new', 'rename', 'save', 'close', 'split', 'focus', 'move', 'arrange'] as const
const NEW_KINDS = ['note', 'canvas', 'pages', 'web', 'terminal', 'online'] as const
function front(tab: Tab): boolean {
  return workspace.showing(tab.paneId)?.id === tab.id
}
const shut = (tab: Tab) => noteBehind(tab) !== null && !protection.agentsMay(noteBehind(tab))
function addressOf(tab: Tab): string | null {
  if (tab.kind !== 'web' || shut(tab)) return null
  return webPages().addressOf(tab.id) ?? workspace.webAddressOf(tab)
}
function tabOf(tab: Tab) {
  const root = workspace.activeSpace?.root
  const url = addressOf(tab)
  const outside = tab.path !== null && workspace.outside(tab.path)
  return {
    id: tab.id,
    kind: tab.kind,
    title: tab.shown,
    ...(tab.path !== null && root && !outside && within(root, tab.path) !== null
      ? { path: relativeTo(root, tab.path) }
      : {}),
    ...(url ? { url } : {}),
    pane: tab.paneId,
    front: front(tab),
    selected: tab.id === workspace.activeTabId,
    ...(isDraft(tab.note) ? { unsaved: true } : {}),
    ...(workspace.previewTabId === tab.id ? { preview: true } : {}),
    ...(tab.note.shared !== null ? { shared: true } : {}),
    ...(tab.kind === 'terminal' ? { running: agentTabKindParts('terminal').running?.(tab.id) ?? false } : {}),
    ...(isOnlineTab(tab) ? { online: true } : {}),
  }
}
function inNote(tab: Tab) {
  const view = viewShowing(tab, (id) => views.of(id))
  return view && whereIn(view, LONGEST_SELECTION)
}
async function selectionIn(tab: Tab): Promise<unknown> {
  if (tab.path !== null && !seen(tab.path)) return null
  switch (TAB_KINDS[tab.kind].selection) {
    case 'words':
      return inNote(tab)
    case 'drawing': {
      const { CanvasStore } = await import('../../canvas/src/api')
      const drawn = CanvasStore.drawing(tab.note, workspace.tabs)
      return drawn ? { picked: drawn.picked } : null
    }
    case 'terminal':
      return (await agentTabKindLoaded('terminal')).selection?.(tab.id, LONGEST_SELECTION) ?? null
    case 'page':
      return tab.page === undefined ? null : { page: tab.page }
    case null:
      return null
  }
}
async function terminalsKnown(): Promise<void> {
  if (workspace.tabs.some((one) => one.kind === 'terminal')) await agentTabKindLoaded('terminal')
}
export async function getContext(call: Call) {
  await terminalsKnown()
  const place = placeOf(call)
  const open = workspace.activeSpace
  if (open?.id !== place.space.id && !reachable(call).some((one) => one.id === open?.id)) {
    const nothing = { space: place.space.name, selected: null, selection: null, tabs: [] }
    return done({ ...nothing, typing: false }, sharedSource(place))
  }
  const front = placeFor(call, null)
  const away = place.space.id !== front.space.id
  const rowOf = (one: Tab) => (away ? { ...tabOf(one), space: front.space.name } : tabOf(one))
  const tab = await frontInReach(call)
  const last = tab?.note.live?.readerAt ?? null
  const named = namedOutside(call)
  const context = {
    space: place.space.name,
    selected: tab ? rowOf(tab) : null,
    selection: tab ? await selectionIn(tab) : null,
    tabs: tabsInReach(call).map(rowOf),
    typing: last !== null && performance.now() - last < TYPING,
  }
  const outside = tab?.kind === 'terminal' ? 'tab titles and terminal output' : named ? 'tab titles' : null
  return done(context, (tab ? sourceOfTab(tab) : null) ?? sharedSource(place) ?? sharedSource(front) ?? outside)
}
function namedOutside(call: Call): boolean {
  return tabsInReach(call).some((one) => TAB_KINDS[one.kind].outsideTitle)
}
function tabsAnswer(call: Call) {
  return done(tabsInReach(call).map(tabOf), namedOutside(call) ? 'tab titles' : null)
}
function tabNamed(call: Call): Tab {
  return tabWithId(call, need(call, 'tab'))
}
function answered(tab: Tab | null | undefined, place?: Place) {
  return done(tab ? tabOf(tab) : null, (tab ? sourceOfTab(tab) : null) ?? (place ? sharedSource(place) : null))
}
function sourceOfTab(tab: Tab): string | null {
  return docSource({ path: tab.path, shared: tab.note.shared })
}
function webOf(call: Call, url: string): string {
  if (!isWebAddress(url)) throw new Refused('bad_arguments', `${url} is not a web address`)
  const kept = siteRule(call.caller.agent?.sites ?? {}, siteNamed(hostOf(url) ?? ''))
  if (kept && kept.rule !== 'allow')
    throw new Refused('site_denied', `${kept.site} is a site this agent may not open here`)
  return url
}
const SECTIONS: readonly SettingsSectionId[] = [
  'general',
  'editor',
  'shortcuts',
  'appearance',
  'browser',
  'ai',
  'agents',
  'terminal',
  'sync',
]
const MOVED: Readonly<Record<string, SettingsSectionId>> = {
  spelling: 'editor',
  markdown: 'editor',
  remote: 'terminal',
  online: 'terminal',
}
function showSettings(call: Call) {
  const asked = maybe(call, 'section') ?? 'general'
  const section = oneOf('section', MOVED[asked] ?? asked, SECTIONS)
  readersView(call, 'Settings')
  settingsWindow().show(section)
  return done({ settings: section })
}
async function openSomething(call: Call) {
  const url = maybe(call, 'url')
  if (url !== null) return answered(openPage(call, webOf(call, url)))
  const shown = maybe(call, 'view')
  if (shown === 'graph') {
    readersView(call, 'the graph')
    workspace.openGraph()
    return answered(workspace.active)
  }
  if (shown === 'scratchpad') {
    readersView(call, 'showing the scratchpad (write to it with write_note, tab scratchpad)')
    const { pad } = await import('../../scratchpad/src/api')
    ;(await pad()).show(null, false)
    return done({ scratchpad: true })
  }
  if (shown === 'settings') return showSettings(call)
  if (shown !== null) throw new Refused('bad_arguments', 'view is graph, scratchpad or settings')
  const place = placeOf(call)
  const relative = judged(place, need(call, 'path'))
  const path = onDisk(place, relative)
  if (!(await entryIn(place, relative))) {
    throw new Refused('no_such_file', `there is nothing at ${relative}`)
  }
  if (place.open) return answered(await openFile(call, path), place)
  const link = `orden://open?space=${encodeURIComponent(place.space.name)}&path=${encodeURIComponent(relative)}`
  readersView(call, `opening a note in another space (the reader can follow ${link})`)
  await workspace.showSpace(place.space.id)
  await workspace.openEntry(path)
  return answered(workspace.active, place)
}
async function newTab(call: Call) {
  const kind = oneOf('kind', maybe(call, 'kind') ?? 'note', NEW_KINDS)
  placeFor(call, null)
  await permitted(call, null, `A new ${kind} tab`)
  switch (kind) {
    case 'web': {
      const url = maybe(call, 'url')
      if (url === null) throw new Refused('bad_arguments', 'a web tab says its url')
      return answered(openPage(call, webOf(call, url)))
    }
    case 'terminal':
    case 'online': {
      const open = (await agentTabKindLoaded(kind)).open
      if (!open) throw new Refused('unsupported_on_this_engine', `there are no ${kind} tabs here`)
      const id = await open(call.args, call.caller, call.over)
      return answered(workspace.tabs.find((one) => one.id === id))
    }
    case 'canvas':
    case 'pages':
      return answered(openUnsaved(call, kind, await blankOf(kind)))
    case 'note': {
      const made = openUnsaved(call, 'note', '')
      const words = text(call, 'content')
      if (words) await notes.writeNote(writerOf(call), { path: '', tab: made.id }, words, wholeText('').rev)
      if (words) markOwn(call, () => made.path)
      return answered(made)
    }
  }
}
async function renameTab(call: Call) {
  const tab = tabNamed(call)
  const name = need(call, 'name').trim()
  if (!name || /[\\/]/.test(name)) throw new Refused('bad_arguments', 'a name is one step, no slash')
  const place = placeFor(call, null)
  if (tab.path !== null && !workspace.outside(tab.path)) {
    const relative = relativeTo(place.space.root, tab.path)
    const folder = folderOf(relative)
    const to = folder ? `${folder}/${name}` : name
    return moveFile({ ...call, args: { path: relative, to, space: place.space.id } })
  }
  if (!isDraft(tab.note) && tab.kind !== 'terminal') {
    throw new Refused('by_hand', `tab ${tab.id} is a ${tab.kind} tab, named by what it shows`)
  }
  await permitted(call, null, `Rename ${tab.note.shown} to ${name}`)
  if (tab.kind === 'terminal') {
    await (await tabKindLoaded('terminal')).rename?.(tab.id, name)
  } else {
    tab.note.name = name
    workspace.scheduleSession()
  }
  return answered(tab)
}
async function saveTab(call: Call) {
  const tab = tabNamed(call)
  if (!isUnsaved(tab.note)) throw new Refused('exists', `tab ${tab.id} has a file already`)
  const behind = noteBehind(tab)
  if (behind !== null) await readable(call, behind, tab.shown)
  const place = placeFor(call, null)
  const relative = judgedForWriting(place, need(call, 'path'))
  const folder = folderOf(relative)
  const file = fileNamed(nameOf(relative), tab.kind)
  writableAt(place, onDisk(place, relative))
  await permitted(call, null, `Save ${tab.note.shown} as ${shownPath(relative)}`)
  const into = folder ? onDisk(place, folder) : place.space.root
  const saved = await workspace.save(tab, into, file)
  if (saved === null) throw new Refused('failed', `tab ${tab.id} could not be saved`)
  if (!samePath(folderOf(saved), into))
    throw new Refused('exists', `tab ${tab.id} was already being saved, and its file is in another folder`)
  return done({ ...tabOf(tab), path: relativeTo(place.space.root, saved) })
}
export async function workspaceTabs(call: Call) {
  const op = oneOf('op', need(call, 'op'), OPS)
  placeFor(call, null)
  await terminalsKnown()
  switch (op) {
    case 'list': {
      const kind = maybe(call, 'kind')
      if (kind !== 'online' && kind !== 'terminal') return tabsAnswer(call)
      const list = (await agentTabKindLoaded(kind)).list
      if (!list) throw new Refused('unsupported_on_this_engine', `there are no ${kind} tabs here`)
      return list(call.args, call.caller, call.over)
    }
    case 'open':
      return openSomething(call)
    case 'new':
      return newTab(call)
    case 'rename':
      return renameTab(call)
    case 'save':
      return saveTab(call)
    case 'close': {
      const tab = tabNamed(call)
      if (front(tab)) readersView(call, 'closing a tab the reader can see')
      workspace.close(tab.id)
      return done({ closed: tab.id })
    }
    case 'split': {
      const tab = tabNamed(call)
      readersView(call, 'a split')
      split('row', tab.id)
      return tabsAnswer(call)
    }
    case 'focus': {
      const tab = tabNamed(call)
      readersView(call, 'bringing a tab to the front')
      workspace.activate(tab.id)
      return answered(tab)
    }
    case 'move': {
      const tab = tabNamed(call)
      const pane = paneFor(tab, maybe(call, 'pane'), maybe(call, 'toward'))
      if (pane === null) {
        throw new Refused('bad_arguments', 'say pane, a pane id from list, or toward: left, right, up or down')
      }
      const at = call.args.at == null ? null : Number(call.args.at)
      readersView(call, 'moving a tab')
      workspace.moveTab(tab.id, pane, at !== null && Number.isInteger(at) && at >= 0 ? at : null)
      return tabsAnswer(call)
    }
    case 'arrange': {
      const named = maybe(call, 'tab') === null ? null : tabNamed(call)
      const layout = need(call, 'layout')
      readersView(call, 'arranging the panes')
      arrange(layout, named)
      return tabsAnswer(call)
    }
  }
}
function split(along: 'row' | 'column', tab?: string): void {
  if (!workspace.canSplit(along, tab)) throw new Refused('failed', 'there is no room for another pane there')
  workspace.split(along, tab)
}
function paneFor(tab: Tab, pane: string | null, toward: string | null): string | null {
  if (pane !== null) return workspace.panes.at(pane) ? pane : null
  if (toward === null || !['left', 'right', 'up', 'down'].includes(toward)) return null
  return paneToward(workspace.panes.frame, tab.paneId, toward as Toward)?.id ?? null
}
function arrange(layout: string, tab: Tab | null): void {
  switch (layout) {
    case 'columns':
    case 'rows':
      split(layout === 'columns' ? 'row' : 'column', tab?.id)
      break
    case 'even':
      workspace.panes.equalise()
      break
    case 'single':
      workspace.collapsePanes()
      break
    default:
      throw new Refused('bad_arguments', 'layout is columns, rows, even or single')
  }
}
export function readerTabs(): ReaderTab[] {
  return workspace.tabs
    .filter((tab) => tab.kind === 'web' && !shut(tab))
    .map((tab) => {
      const shown = workspace.panes.at(tab.paneId) !== null && front(tab)
      const home = workspace.spaceOf(tab.note)
      const space = workspace.spaces.find((one) => one.id === home)?.name
      return {
        id: tab.id,
        title: tab.shown,
        url: addressOf(tab) ?? '',
        ...(space ? { space } : {}),
        front: shown && tab.paneId === workspace.panes.focusedId,
        on_screen: shown,
      }
    })
}
const LENT_UNMARKED = ACTIVE_FOR + 5_000
export async function lendTab(id: string): Promise<null> {
  const tab = workspace.tabs.find((one) => one.id === id && one.kind === 'web')
  if (!tab || shut(tab)) return null
  const lending = portOf('web.lending')
  if (!lending.ok) return null
  await lending.value.lend(tab.id, {
    url: tab.address ?? workspace.webAddressOf(tab),
    path: tab.path,
    own: apartOf(tab),
  })
  setTimeout(() => {
    if (!(tab.id in agentMarks.on)) lending.value.unlend(tab.id)
  }, LENT_UNMARKED)
  return null
}

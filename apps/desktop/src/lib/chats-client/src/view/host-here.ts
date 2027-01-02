import { chatOf, chatText } from '@orden/chats'
import { type Into, onceLoaded, type OpenHow, webPages, pressLoaded } from '@orden/contracts'
import { type LinkedPlace, pageFragment } from '@orden/markdown/links'
import { showProfile } from '../../../accounts-ui/src/api'
import { chatReplies } from '../../../ai-chat/src/api'
import { type Tab } from '../../../documents/src/api'
import { chatsMadeHere, chatsShownHere } from '../../../gates/src/api'
import { links } from '../../../link-index/src/api'
import { pickedLink } from '../../../link-format/src/api'
import { chosenIcon, chosenTint } from '../../../marks/src/api'
import { modes } from '../../../modes/src/api'
import { insideSpace, onDisk, samePath } from '../../../platform/src/api'
import { protection } from '../../../protect/src/api'
import { awayEntries } from '../../../row-menu/src/api'
import { canWriteAt } from '../../../sharing/src/api'
import { shortcuts } from '../../../shortcuts/src/api'
import { SidebarWidth } from '../../../sidebar/src/api'
import { draggedTab } from '../../../ui-kit/src/api'
import { followHref, followNote, workspace } from '../../../workspace/src/api'
import { sync } from '../../../sync-store/src/api'
import { chatsHere } from './here'
import { hostChats } from './host'
import NoteMark from './NoteMark.svelte'
import { openChat } from './open'
import { store } from './source.svelte'

const keeping = onceLoaded(() => import('./keep'))
const width = new SidebarWidth(() => 'right', 'orden:chat-members-width')
const pointerTo = (chat: string) => chatText({ v: 1, chat })
function show(is: (tab: Tab) => boolean, text: string, name: string, path: string | null, how: OpenHow): void {
  const open = workspace.tabHere((one) => one.kind === 'channel' && is(one))
  if (!open) workspace.openView(text, name, path, how, 'channel')
  else if (how.activate !== false) workspace.activeTabId = open.id
}
async function openPlace(place: LinkedPlace, from: Into): Promise<void> {
  const { target } = place
  const root = workspace.rootAround(from)
  const there = root !== null && (await onDisk(insideSpace(root, target))) === 'there'
  const path = there ? target : (links.reachedOf(root ?? from, { kind: 'markdown', target }) ?? target)
  await workspace.followLink({ ...place, path, page: pageFragment(place.heading) }, 'plain', from)
}
hostChats({
  here: (chats) => chatsHere(chats, workspace.activeSpace?.root),
  opens: () => true,
  isOpen: ({ id, path }) =>
    path === null ? workspace.active?.note.text === pointerTo(id) : workspace.active?.path === path,
  staysOpen: async (chat) => {
    const open = workspace.tabs.filter(({ kind, path }) => kind === 'channel' && !(path && protection.locked(path)))
    const shown = open.map(async ({ path, note }) => (path ? store().chatAt(path) : chatOf(note.text)?.chat))
    return (await Promise.all(shown)).some((one) => one === chat || one === null)
  },
  openEntry: ({ id, path, name }, message, how = {}) => {
    if (path) openChat(path, how, message)
    else show((tab) => tab.note.text === pointerTo(id), pointerTo(id), name ?? 'Chat', null, how)
  },
  showChat: (path, name, how) => show((tab) => samePath(tab.path, path), '', name, path, how),
  showsChats: () => chatsShownHere(),
  showChats: () => workspace.showPanel('chats'),
  activeRoot: () => workspace.activeSpace?.root ?? null,
  spaceId: () => {
    const root = workspace.activeSpace?.root
    return root ? sync.remoteIdFor(root) : null
  },
  makesIn: () => {
    const root = workspace.activeSpace?.root
    return root && chatsMadeHere() && canWriteAt(root) ? root : null
  },
  freeName: (dir, name) => workspace.freeName(dir, name),
  loadTree: () => void workspace.loadTree(),
  canWrite: (path) => canWriteAt(path),
  away: (path) => awayEntries(path),
  rename: (path, name) => workspace.rename(path, name),
  carried: (transfer) => {
    const notes = workspace.carriedNotes(transfer)
    if (notes.length) return { notes, address: null }
    const web = workspace.tabs.find((one) => one.id === draggedTab(transfer))
    const address = web && (webPages().addressOf(web.id) ?? web.address ?? workspace.webAddressOf(web))
    return { notes, address: address ?? null }
  },
  followHref: (href, press) => followHref(href, press),
  openPlace: (place, from) => void openPlace(place, from),
  rootHolding: (from) => workspace.rootAround(from),
  linkTarget: (from, target) => links.targetOf(from, { kind: 'wikilink', target }),
  linksVersion: () => links.version,
  locksSeen: () => links.locksSeen(),
  noteIndex: (from) => links.index(from),
  followNote: (from, jump, press) => followNote(jump, press, from),
  writeLink: () => pickedLink,
  editorModes: () => modes.settings,
  noteLocked: (path) => protection.locked(path),
  noteText: (path) => workspace.noteText(path),
  openNote: (path) => void workspace.openAside(path),
  membersWidth: () => width,
  pressed: (id, event) => shortcuts.pressed(id, event),
  editorKeys: () => shortcuts.forEditor,
  keyTip: (label, id) => shortcuts.tip(label, id),
  chosenIcon: (path) => chosenIcon(path),
  chosenTint: (path) => chosenTint(path),
  noteMark: NoteMark,
  showProfile: (id, from, space) => showProfile(id, from, space),
  keeps: (entry) => !entry?.path || canWriteAt(entry.path),
  saveAsNote: async (page, message) => (await keeping()).saveAsNote(page, message),
  addAsTask: (page, message) => void pressLoaded(keeping).then((keep) => keep.addAsTask(page, message)),
  askOrden: async (chat, question, parent) => (await chatReplies()).askOrden(chat, question, parent),
})

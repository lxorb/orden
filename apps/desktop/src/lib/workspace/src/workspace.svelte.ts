import { mayLeaveShared, sharedWithYou } from '../../sharing/src/api'
import { untrack } from 'svelte'
import { type Confirming, modes, noteId } from '../../modes/src/api'
import {
  askSheet,
  type Entry,
  type PickedFile,
  type Read,
  chatsEnding,
  providePort,
  surfaceLoad,
  syncStore,
  tabKindLoaded,
  WELCOME_PATH,
  webPages,
  type OpenHow,
  type OpenNote,
  type Saved,
  unawaited,
} from '@orden/contracts'
import { type FoldLines, type NoteJump, sameFolds, type SpaceTag } from '@orden/editor'
import { account, arriving } from '../../accounts/src/api'
import { diskPathOf, seed } from '../../web-backend/src/api'
import { basesOn, hiddenKinds, panelHere } from '../../gates/src/api'
import { keptAway } from '../../away/src/api'
import {
  blockIds,
  isChatTarget,
  isCanvasTarget,
  isPagesTarget,
  isPdfTarget,
  isTabFile,
  isWebTarget,
  type LinkKind,
} from '@orden/markdown/links'
import { freePath } from '@orden/markdown/paths'
import { bodyFor } from '@orden/markdown/note-name'
import { fileAddress, openerFor, sharedKind } from './openers'
import { links, type Retargeting } from '../../link-index/src/api'
import {
  kindOnDisk,
  onDisk,
  fileThere,
  insideOnly,
  askCase,
  folderOf,
  insideSpace,
  isMarkdownPath,
  movedTo,
  nameOf,
  pathKey,
  pathKeys,
  relativeTo,
  samePath,
  sameSpelling,
  within,
  spaceHolding,
  withinSpace,
  nameFromContent,
  shownName,
  afterQuiet,
  inTime,
  isRecord,
  Kept as KeptValue,
  keepJson,
  stored,
  log,
  invoke,
  asked,
  SHARED_TO_READ,
  isDesktop,
  isNative,
  joinPath,
  openExternal,
  oneAtATime,
  oneWriteAt,
  answered,
  mark,
  markPainted,
  look,
  absentFrom,
  lookedAt,
  ONE,
  type RootId,
  rootIdentity,
  waited,
  readText,
  keepVersion,
  picturesBeside,
  windowNumber,
} from '../../platform/src/api'
import { startup } from '../../launch/src/api'
import { besideAt, howFor, type LinkAsk, type TabAsk } from './new-tab'
import { carried, carriedRows, busy, message, readTint, viewport } from '../../ui-kit/src/api'
import type { TreeRow } from '../../ui-kit/src/api'
import { scanFootnotes } from './footnotes'
import { GIVE_UP, keepsWords, wordsKept } from '../../parting/src/api'
import {
  holdsRetiredTab,
  type DocumentStart,
  holdsWords,
  type Lent,
  NoteDoc,
  unixLines,
  Tab,
  UNTITLED,
  OpenDocuments,
  secondWebTabs,
  draftFile,
  fileNamed,
  hasWords,
  isDraft,
  isUnsaved,
  acrossNow,
  lineOfHeading,
  scanHeadings,
} from '../../documents/src/api'
import {
  arrangementIn,
  arrivingWith,
  type Draft,
  frameDraft,
  frameOf,
  type Layout,
  panesOf,
  readSession,
  type Session,
  unlent,
  type ClosedTab,
  ClosedTabs,
  Layouts,
  type LeftTab,
  Positions,
  panels,
  type Panel,
  type PanelSide,
  type Sides,
  loadSlots,
  loadSessionsLeft,
  loadUnwritten,
  loadWritten,
  wordless,
} from '../../session/src/api'
import {
  Bookmarks,
  FolderIcons,
  ItemMetaStore,
  Excluded,
  Archive,
  ArchivedSpaces,
  SpaceGraphSettings,
} from '../../space-kept/src/api'
import { notesOnly, protection, unlocks } from '../../protect/src/api'
import { DeviceView } from './device.svelte'
import { changeText, writeIfAbsent, writeNewNote } from '../../file-writes/src/api'
import {
  type Along,
  type Frame,
  panesIn,
  withoutPane,
  successor,
  type Landing,
  Panes,
  type Around,
  closedAround,
  alongOf,
  madeFirst,
  type Side,
} from '../../panes/src/api'
import {
  type FileOp,
  FileOps,
  inFlight,
  keeping,
  keepingShared,
  type KeptByPath,
  type Kind,
} from '../../file-ops/src/api'
import type { Whole } from './composing'
import { type Filling, fills } from './panel-fills'
import * as spaces from './spaces'
import * as ahead from './ahead'
import { firstScreen } from '../../first-screen/src/api'
import * as text from './note-text'
import { Saving } from './saving.svelte'
import { TAB_KINDS, type TabKind } from '../../tab-kinds/src/api'
import { type Binning, type FileAction, FileActions, type Kept } from '../../file-undo/src/api'
import {
  outermost,
  Selection,
  folderFor,
  folderNote,
  folderNotePath,
  folderOfNote,
  linkedFiles,
  namedNote,
  noteToNest,
  unnesting,
  anyOpen,
  flatRows,
  standsOpen,
  entryAt,
  filesIn,
  withComing,
  withEntry,
  withMove,
  withoutEntry,
  withoutPictureFolders,
  withoutRows,
  rowIds,
  orderedTree,
  formerOrder,
  shownNames,
  Arranged,
  SpaceSorting,
} from '../../tree/src/api'
import { plainOrigin } from '@orden/scan/web-address'
import { apartOf, readWebFile } from '@orden/scan/shortcut'
import { agentMarks } from './agent-marks.svelte'
import { filesUnder, SpaceFiles } from './space-files.svelte'
import { services } from './services'

export interface TreeOptions {
  showHidden: boolean
}
export interface Space {
  id: string
  name: string
  root: string
}
export type { NoteDoc, Tab, TabKind } from '../../documents/src/api'
export type { Entry } from '@orden/contracts'
export type NewKind = 'note' | 'canvas' | 'pages' | 'web' | 'database'
export { SHARED_TO_READ }
type SeenIn = RootId | null | undefined
interface Moved {
  left: string[]
  copied: boolean
}
export interface Naming {
  path: string
  appending: boolean
  making: NewKind | null
  draft: string | null
}
const PLACEHOLDER: Record<NewKind, string> = {
  note: 'Untitled.md',
  canvas: 'Untitled.canvas',
  pages: 'Untitled.pages',
  web: 'Untitled.url',
  database: 'Untitled',
}
export type { Heading } from '../../documents/src/api'
const STORAGE_KEY = 'orden:workspace'
const SPACES_KEY = 'orden:spaces'
const GONE_KEY = 'orden:spaces-gone'
function spacesFrom(saved: unknown): Space[] {
  if (!Array.isArray(saved)) return []
  const out: Space[] = []
  for (const one of saved) {
    if (!isRecord(one)) continue
    const { id, name, root } = one
    if (typeof id !== 'string' || typeof name !== 'string' || typeof root !== 'string') continue
    if (out.some((held) => held.id === id || samePath(held.root, root))) continue
    out.push({ id, name, root })
  }
  return out
}
function sameIds<T>(state: T, shared: readonly Space[], mine: readonly Space[]): T {
  let text = JSON.stringify(state)
  for (const one of mine) {
    const same = shared.find((held) => samePath(held.root, one.root))
    if (same && same.id !== one.id) text = text.replaceAll(JSON.stringify(one.id), JSON.stringify(same.id))
  }
  return JSON.parse(text) as T
}
const TREE_KEY = 'orden:tree'
const SESSION_DELAY = 400
const SESSION_AT_MOST = 1_000
const PLAIN_TEXT = /\.(txt|text)$/i
const TRAIL = 30
const unread = (path: string) => import('./notices.svelte').then((one) => one.unread.there(path))
const changes = () => import('./space-changes')
const composing = () => import('./composing')
const essentials = () => import('./essentials.svelte')
const paneStays = (strip: number, showing: Tab | null) => strip > 0 || (showing?.essential ?? null) !== null
const sets = () => import('./sets.svelte').then((one) => one.sets)
function fromFolder(folder: string, target: string): string | null {
  const parts = folder.split('/').filter(Boolean)
  for (const part of target.split('/')) {
    if (part === '' || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.pop() === undefined) return null
  }
  return parts.length ? parts.join('/') : null
}
function lineOfTarget(doc: string, jump: NoteJump): number | null {
  if (jump.block !== null) return blockIds(doc).find((one) => one.id === jump.block)?.line ?? null
  if (jump.heading === null) return null
  return lineOfHeading(scanHeadings(doc), jump.heading)
}
const treeOptionsFrom = (saved: unknown): TreeOptions => ({ showHidden: isRecord(saved) && saved.showHidden === true })
function emptyMap<T>(): Map<string, T> {
  return new Map<string, T>()
}
let paperIndex: ReturnType<ReturnType<typeof services>['papers']> | null = null
function papers() {
  paperIndex ??= services()
    .papers()
    .catch((error: unknown) => {
      paperIndex = null
      throw error
    })
  return paperIndex
}
const unfetched = () => undefined
const here = ({ lent }: { lent?: Lent | null | undefined }) => !lent || account.ownerNow(lent.to) === account.who
const lentDraft = ({ dirty, live, unsent }: NoteDoc, lent: Lent) => ({
  doc: live.roomWords.toString(),
  lent,
  ...(dirty ? { unsent: unsent() } : {}),
})
const readOnly = (tab: Tab) => tab.note.reads && tab.path === null && tab.note.shared === null
function worthReopening(tab: Tab): boolean {
  return !tab.inPrivate && !tab.nowhere && !readOnly(tab) && (!isDraft(tab.note) || hasWords(tab.note))
}
export const tabOverview = $state<{ open: boolean; out: string[]; lifted: string[] }>({
  open: false,
  out: [],
  lifted: [],
})
export const paletteWords = $state<{ words: string | null }>({ words: null })
export function toggleTabOverview(): void {
  void askSheet('overview')
  tabOverview.open = !tabOverview.open
}
const unsaved = (tab: Tab) => isDraft(tab.note) && hasWords(tab.note)
export function archivedRefused(): void {
  busy.failed('Its space is archived')
}
class Workspace {
  private readonly pdfPageNotes = new Map<string, Promise<string | null>>()
  private readonly sharedSpaces = new KeptValue<Space[]>(SPACES_KEY, spacesFrom, {
    heard: () => {
      if (this.activeSpaceId !== null) void spaces.showHeld(this)
    },
  })
  get spaces(): Space[] {
    return this.sharedSpaces.value
  }
  changeSpaces(make: (all: Space[]) => Space[]): void {
    this.sharedSpaces.reread()
    const before = this.spaces
    this.sharedSpaces.change(make)
    const left = before.filter((one) => !this.spaces.some((kept) => kept.id === one.id))
    if (left.length) keepJson(GONE_KEY, [...left, ...spacesFrom(stored(GONE_KEY))].slice(0, 64))
  }
  formerId(root: string): string | null {
    const was = spacesFrom(stored(GONE_KEY)).find((one) => samePath(one.root, root))
    return was && !this.spaces.some((one) => one.id === was.id) ? was.id : null
  }
  async spaceCameBack(from: string, at: string): Promise<void> {
    if (!samePath(from, at)) (await changes()).cameBack(this.spaces, from, at)
    await this.loadSpaces()
  }
  private spaceOn = $state<string | null>(null)
  private peeking = $state<string | null>(null)
  get activeSpaceId(): string | null {
    return this.spaceOn
  }
  set activeSpaceId(id: string | null) {
    if (id !== this.peeking) this.peeking = null
    this.spaceOn = id
  }
  get openedArchived(): string | null {
    const id = this.peeking
    const open = id !== null && id === this.spaceOn ? this.spaces.find((one) => one.id === id) : undefined
    return open && this.archivedSpaces.has(open.root) ? open.id : null
  }
  async openArchived(id: string): Promise<void> {
    if (!this.spaces.some((one) => one.id === id)) return
    this.peeking = id
    await this.showSpace(id)
  }
  readonly archivedSpaces = new ArchivedSpaces(() => void this.leaveArchived())
  sharedRoot = $state.raw<(root: string) => boolean>(() => false)
  get shownSpaces(): Space[] {
    const opened = this.openedArchived
    return spaces.ownFirst(
      this.spaces.filter((one) => one.id === opened || !this.archivedSpaces.has(one.root)),
      this.sharedRoot,
    )
  }
  setOf = $state.raw<(tab: Tab) => string | null>(() => null)
  archivedTab(tab: Tab): boolean {
    if (this.panes.at(tab.paneId)) return false
    const key = this.setOf(tab)
    if (key === null || key === this.openedArchived) return false
    return this.spaces.some((one) => one.id === key && this.archivedSpaces.has(one.root))
  }
  spaceOfTab(tab: Tab): string | null {
    const key = this.panes.at(tab.paneId) ? this.activeSpaceId : this.setOf(tab)
    return key !== null && this.spaces.some((one) => one.id === key) ? key : null
  }
  openHere(id: string, how: OpenHow = {}): void {
    const tab = this.tabs.find((one) => one.id === id)
    if (!tab) return
    if (this.panes.at(tab.paneId) || this.spaceOfTab(tab) === null) {
      this.activate(id)
      return
    }
    const here = this.tabHere((one) => one.note === tab.note)
    if (here) {
      this.activate(here.id)
      return
    }
    const copy = this.copyOf(tab, this.panes.focusedId)
    copy.address = webPages().addressOf(tab.id) ?? tab.address
    copy.inPrivate = tab.inPrivate
    copy.page = tab.page
    if (tab.kind === 'web') webPages().copyPage(tab.id, copy.id, copy.address ?? null, tab.inPrivate)
    this.arrive(copy, how)
    this.persist()
  }
  private tuckedBy = $state.raw<Record<string, Tab>>({})
  get tucked(): readonly Tab[] {
    return Object.entries(this.tuckedBy).flatMap(([id, twin]) => (this.tabs.some((one) => one.id === id) ? [twin] : []))
  }
  twinOf(id: string): Tab | null {
    return this.tuckedBy[id] ?? null
  }
  turn(id: string, other?: { words: string; title: string }): Tab | null {
    const tab = this.tabs.find((one) => one.id === id)
    if (!tab) return null
    const kind = TAB_KINDS[tab.kind].turns
    const twin = this.tuckedBy[id] ?? (other && kind ? this.twinMade(tab, { ...other, kind }) : null)
    if (!twin) return null
    const front = this.panes.at(tab.paneId)?.activeTabId === id
    twin.paneId = tab.paneId
    twin.essential = tab.essential
    this.tabs = this.tabs.map((one) => (one === tab ? twin : one))
    const rest = Object.fromEntries(Object.entries(this.tuckedBy).filter(([key]) => key !== id))
    this.tuckedBy = { ...rest, [twin.id]: tab }
    if (this.previewTabId === id) this.previewTabId = null
    if (this.heldTabId === id) this.heldTabId = twin.id
    if (front) this.activeTabId = twin.id
    this.persist()
    return twin
  }
  private twinMade(tab: Tab, other: { kind: TabKind; words: string; title: string }): Tab {
    const here = this.panes.at(tab.paneId) ? this.activeSpaceId : null
    const note = this.document({
      kind: other.kind,
      path: null,
      name: other.title,
      text: other.words,
      dirty: false,
      home: tab.note.home ?? here,
    })
    return new Tab(note, tab.paneId)
  }
  untuck(id: string): void {
    if (this.dropTwin(id)) this.persist()
  }
  private dropTwin(id: string): boolean {
    const twin = this.tuckedBy[id]
    if (!twin) return false
    this.tuckedBy = Object.fromEntries(Object.entries(this.tuckedBy).filter(([key]) => key !== id))
    this.gone(twin)
    return true
  }
  private gone(tab: Tab) {
    webPages().forget(tab.id)
    this.saving.closed(tab.note)
  }
  private withTwins(tabs: readonly Tab[]): Tab[] {
    return [...tabs, ...tabs.flatMap((one) => this.tuckedBy[one.id] ?? [])]
  }
  get shownTabs(): Tab[] {
    return this.tabs.filter((tab) => !this.archivedTab(tab))
  }
  private diskTree = $state.raw<Entry | null>(null)
  private readonly listedTree = $derived.by((): Entry | null =>
    this.diskTree && !this.treeOptions.showHidden ? withoutPictureFolders(this.diskTree) : this.diskTree,
  )
  get tree(): Entry | null {
    return this.listedTree
  }
  set tree(tree: Entry | null) {
    this.diskTree = tree
  }
  get wholeTree(): Entry | null {
    return this.diskTree
  }
  private strip = $state<Tab[]>([])
  get tabs(): Tab[] {
    return this.strip
  }
  set tabs(next: Tab[]) {
    const before = this.strip
    this.strip = next
    for (const [tab, keeper] of secondWebTabs(before, next)) this.asUnsaved(tab, keeper)
  }
  asUnsaved(tab: Tab, keeper: Tab) {
    const pages = webPages()
    const url = pages.addressOf(keeper.id) ?? keeper.address ?? this.webAddressOf(keeper)
    tab.apart = apartOf(keeper)
    tab.behind = keeper.path ?? keeper.behind
    tab.note = this.document({
      kind: 'web',
      path: null,
      name: url ? plainOrigin(url) : 'New tab',
      text: '',
      dirty: false,
      home: this.spaceOf(keeper.note),
    })
    tab.address = url ?? undefined
    pages.named(tab.id, url, pages.of(keeper.id).title || tab.note.name)
  }
  readonly panes = new Panes(() => {
    this.scheduleSession()
    this.saving.hurry()
    if (!viewport.touch) return
    const shown = new Set(this.panes.all.map((one) => one.activeTabId))
    for (const tab of this.tabs) if (!shown.has(tab.id) && unsaved(tab)) void this.save(tab, undefined, undefined, true)
  })
  readonly layouts = new Layouts()
  panel = $state<Panel | null>(null)
  private panelChosen = false
  right = $state<Panel[]>(panels.rightFrom(undefined))
  rightPanel = $state<Panel | null>(null)
  lastRight: Panel | null = null
  lastLeft = $state<Panel>('tree')
  previewTabId = $state<string | null>(null)
  private besideLast: { opener: string; tab: string } | null = null
  private choosing: { id: string; used: readonly string[] } | null = null
  readonly essentialsComing: string[] = []
  private nowNaming = $state.raw<Naming | null>(null)
  private readonly keptTreeOptions = new KeptValue<TreeOptions>(TREE_KEY, treeOptionsFrom, {
    heard: () => void this.loadTree(),
  })
  get treeOptions(): TreeOptions {
    return this.keptTreeOptions.value
  }
  readonly undone = new FileActions()
  readonly closed = new ClosedTabs()
  private away: ClosedTab[] = []
  get tags(): SpaceTag[] {
    return links.spaceTags
  }
  readonly device = new DeviceView()
  readonly bookmarks = new Bookmarks(
    () => this.activeSpace?.root ?? null,
    () => {
      if (this.tabs.some((one) => one.essential !== null)) void essentials().then((one) => one.kept())
    },
  )
  readonly folderIcons = new FolderIcons(() => this.activeSpace?.root ?? null)
  readonly itemMeta = new ItemMetaStore((path) => this.rootHolding(path))
  readonly arranged = new Arranged(() => this.activeSpace?.root ?? null)
  readonly graphSettings = new SpaceGraphSettings(() => this.activeSpace?.root ?? null)
  readonly sorting = new SpaceSorting()
  readonly excluded = new Excluded(() => this.activeSpace?.root ?? null)
  readonly archive = new Archive(() => this.activeSpace?.root ?? null)
  readonly protection = protection
  leftOutOf(root: string): string[] {
    return [...this.excluded.of(root), ...this.archive.keysOf(root)]
  }
  get leftOut(): string[] {
    const root = this.activeSpace?.root
    return root === undefined ? [] : this.leftOutOf(root)
  }
  private readonly picked = new Selection()
  private readonly saving = new Saving(this)
  private readonly session = afterQuiet(() => this.persist(), SESSION_DELAY, SESSION_AT_MOST)
  readonly opened = new OpenDocuments(
    () => this.tabs,
    (start) => {
      if (start.path !== null) unawaited(picturesBeside(start.path, start.text))
      return new NoteDoc(
        start,
        (one) => this.saving.edited(one),
        (one) => unawaited(untrack(() => this.seeFolder(one))),
      )
    },
    () => this.saving.unwritten,
  )
  positions = new Positions()
  readonly fileOps = new FileOps()
  constructor() {
    $effect.root(() => {
      let was: string | undefined
      $effect(() => {
        const who = `${account.user?.id ?? ''} ${account.spaces.map((one) => `${one.id}:${one.name}:${one.role}`).join(' ')}`
        const first = was === undefined
        was = who
        if (first) return
        untrack(() => {
          this.saving.rolesChanged()
          if (this.restored) void this.loadSpaces()
        })
      })
      $effect(() => {
        if (account.who !== null || account.noAccountForSure) untrack(() => unawaited(this.sharedFor()))
      })
    })
    this.fileOps.follow((op) => op.op === 'removed' && op.heard && this.keepUnsavedUnder(op.path))
    this.fileOps.follow((op) => {
      if (op.op === 'moved' && op.kind !== 'space') this.heardMove(op.from, op.to, true)
    })
    this.fileOps.follow((op) => this.opened.follow(op, (id) => this.close(id)))
    this.fileOps.follow((op) => this.positions.follow(op))
    this.fileOps.follow((op) => this.unshown(op) && this.device.follow(op))
    this.fileOps.follow((op) => this.closed.follow(op))
    this.fileOps.follow((op) => this.undone.follow(op))
    this.fileOps.follow((op) => {
      if (op.op !== 'moved' || op.kind === 'space') return
      for (const tab of this.tabs) {
        const to = tab.essential && movedTo(tab.essential, op.from, op.to, op.root ?? undefined)
        if (to) tab.essential = to
      }
    })
    this.fileOps.follow((op) => {
      if (op.op === 'moved') rowIds.moved(op.from, op.to)
      else if (op.op === 'removed') rowIds.gone(op.path)
    })
    for (const store of [
      this.picked,
      this.bookmarks,
      this.folderIcons,
      this.itemMeta,
      this.arranged,
      this.excluded,
      this.archive,
      this.graphSettings,
      this.sorting,
      this.protection,
      unlocks,
    ]) {
      const kept = store === this.protection ? keepingShared(store) : keeping(store)
      this.fileOps.follow(this.rowStores.has(store) ? (op) => this.unshown(op) && kept(op) : kept)
    }
    this.fileOps.follow((op) => links.follow(op))
    this.fileOps.follow((op) => {
      if (op.op === 'moved') {
        void invoke('rehome_snapshots', { from: op.from, to: op.to }).catch(() => 0)
        void papers().then(({ paperMoved }) => paperMoved(op.from, op.to), unfetched)
      } else if (op.op === 'removed') {
        void papers().then(({ paperGone }) => paperGone(op.path), unfetched)
      }
    })
    this.fileOps.follow((op) => op.op === 'moved' && this.shown.delete(`${op.from}\n${op.to}`))
  }
  readonly activeSpace = $derived(this.spaces.find((space) => space.id === this.activeSpaceId) ?? null)
  readonly active = $derived(this.tabs.find((tab) => tab.id === this.activeTabId) ?? null)
  get activeTabId(): string | null {
    return this.panes.focused.activeTabId
  }
  set activeTabId(id: string | null) {
    const tab = id === null ? null : (this.tabs.find((one) => one.id === id) ?? null)
    if (id !== null && !tab) return
    if (tab && !this.panes.at(tab.paneId)) {
      void sets().then((one) => one.reveal(tab.id))
      return
    }
    const paneId = tab?.paneId ?? this.panes.focusedId
    this.panes.focus(paneId)
    this.panes.activate(paneId, tab?.id ?? null)
  }
  tabsIn(paneId: string): Tab[] {
    return this.tabs.filter((tab) => tab.paneId === paneId && !tab.essential)
  }
  heldIn(paneId: string): Tab[] {
    return this.tabs.filter((tab) => tab.paneId === paneId)
  }
  get documents(): NoteDoc[] {
    return this.opened.all.filter((note) => note.waits === null)
  }
  private get waiting(): NoteDoc[] {
    return this.opened.all.filter((note) => note.waits !== null)
  }
  documentAt(path: string): NoteDoc | null {
    const open = this.opened.at(path)
    return open && (open.waits !== null || !holdsWords(open.kind)) ? null : open
  }
  isOpen(path: string): boolean {
    return this.opened.at(path) !== null
  }
  isShown(note: NoteDoc): boolean {
    return this.opened.shown.includes(note)
  }
  async glance(asked: string): Promise<{ note: NoteDoc; release: () => void } | null> {
    const path = this.spelled(asked)
    const held = await this.opened.glance(path, async () => {
      const text = await readText(path)
      return text === null ? null : this.document({ kind: 'note', path, name: nameOf(path), text, dirty: false })
    })
    if (!held) return null
    const { note, letGo } = held
    const release = () => {
      letGo()
      this.leftBehind(note)
    }
    if (note.kind === 'note') return { note, release }
    release()
    return null
  }
  async whileHeld<T>(note: NoteDoc, run: () => Promise<T>): Promise<T> {
    if (!this.documents.includes(note)) return run()
    const letGo = this.opened.hold(note)
    try {
      return await run()
    } finally {
      letGo()
      this.leftBehind(note)
    }
  }
  private leftBehind(note: NoteDoc) {
    if (this.isShown(note)) return
    if (isDraft(note) && hasWords(note)) {
      this.closed.restore(this.closedWith(this.closed.stack, note))
      this.persist()
      void this.trashWords(note)
    }
    this.saving.closed(note)
  }
  get openNotes(): { key: string; path: string; note: NoteDoc }[] {
    return this.opened.shown
      .filter((note) => holdsWords(note.kind) && (note.path !== null || (note.lent !== null && here(note))))
      .map((note) => ({ key: note.key, path: note.path ?? '', note }))
  }
  readonly relativeNote = $derived.by((): string | null => {
    const root = this.activeSpace?.root
    const path = this.active?.path ?? this.recent[0] ?? null
    if (root === undefined || path === null) return null
    return within(root, path)
  })
  heldTabId = $state<string | null>(null)
  readonly panelTab = $derived(this.tabs.find((tab) => tab.id === this.heldTabId) ?? this.active)
  readonly panelNote = $derived.by((): string | null => {
    const root = this.activeSpace?.root
    const path = this.panelTab?.path ?? null
    if (root === undefined || path === null) return null
    return within(root, path)
  })
  holdPanel(tabId: string | null) {
    this.heldTabId = tabId
  }
  readonly held = $derived(!!this.heldTabId && this.panelTab?.id === this.heldTabId)
  holdable(panel: Panel | null): boolean {
    return !viewport.touch && (panel === 'outline' || panel === 'links')
  }
  readonly holdablePanel = $derived.by((): Panel | null => {
    for (const panel of [this.panel, this.openOn('right')]) {
      if (this.holdable(panel)) return panel
    }
    return null
  })
  readonly headings = $derived.by(() => scanHeadings(this.markdownOfPanel))
  readonly footnotes = $derived.by(() => scanFootnotes(this.markdownOfPanel))
  readonly panelFilling = $derived.by((): Filling | null => {
    const tab = this.panelTab
    if (!tab) return null
    return {
      kind: tab.kind,
      markdown: tab.kind === 'note' && (tab.path === null || isMarkdownPath(tab.path)),
    }
  })
  fills(panel: Panel): boolean {
    return fills(panel, this.panelFilling)
  }
  private get markdownOfPanel(): string {
    const tab = this.panelTab
    return tab?.kind === 'note' && !this.protection.locked(tab.path) ? tab.doc : ''
  }
  readonly files = $derived.by((): Entry[] => filesUnder(this.tree))
  readonly notes = $derived(this.files.filter((one) => !isTabFile(one.name)))
  readonly shownFiles = $derived.by((): Entry[] =>
    this.tree === null ? [] : this.files.filter((one) => !isChatTarget(one.path)),
  )
  listedIn(tree: Entry): Entry[] {
    return filesUnder(tree).filter((one) => !isChatTarget(one.path))
  }
  readonly spaceFiles = new SpaceFiles(this)
  readonly shownTree = $derived.by((): Entry | null => {
    const coming = this.tree && arriving.coming.size ? withComing(this.tree, [...arriving.coming]) : this.tree
    if (!coming) return null
    const listed = withoutRows(coming, (entry) => !entry.is_dir && isChatTarget(entry.path))
    return orderedTree(this.unkept(this.unarchived(listed)), (folder) => this.arranged.listOf(folder))
  })
  inEssentials(path: string): boolean {
    const root = this.activeSpace?.root
    if (root === undefined || !within(root, path)) return false
    const at = relativeTo(root, path)
    return this.bookmarks.list.some((one) => one.kind === 'note' && samePath(one.path, at))
  }
  private unkept(tree: Entry): Entry {
    const root = this.activeSpace?.root
    const kept = this.bookmarks.list.filter((one) => one.kind === 'note').map((one) => one.path)
    if (root === undefined || !kept.length) return tree
    return withoutRows(tree, (entry) => {
      if (entry.is_dir) return false
      const at = relativeTo(root, entry.path)
      return kept.some((one) => samePath(one, at))
    })
  }
  private unarchived(tree: Entry): Entry {
    const root = this.activeSpace?.root
    const keys = root === undefined ? null : this.archive.keysOf(root)
    if (root === undefined || !keys?.size) return tree
    return withoutRows(tree, (entry) => keys.has(relativeTo(root, entry.path)))
  }
  readonly nothingToShow = $derived(arriving.showing && !this.spaces.length && !this.tree && !arriving.coming.size)
  restored = $state(false)
  private restoring = false
  private spacesHeard: () => void = () => undefined
  private readonly spacesRead = new Promise<void>((heard) => {
    this.spacesHeard = heard
  })
  async spacesKnown(): Promise<void> {
    if (this.restored) return
    if (this.restoring) await this.spacesRead
    else await this.loadSpaces()
  }
  async restore() {
    this.restoring = true
    try {
      await this.readSitting()
    } catch (error) {
      unawaited(startup.shown())
      throw error
    } finally {
      this.spacesHeard()
      this.restored = true
      unawaited(this.sharedFor())
      ahead.forgetAhead()
      if (this.settingsAsked) {
        this.settingsAsked = false
        this.openSettings()
      }
    }
  }
  private async readSitting() {
    if (!isNative) {
      try {
        if (await seed()) {
          ;(await import('./first-visit.svelte')).firstVisit.seeded()
          await services().beginSetup(account.signedIn)
        }
      } catch (error) {
        log('warn', `first visit: nothing seeded - ${String(error)}`)
      }
    }
    const own = await Promise.all([loadSlots(), loadWritten()]).then(
      ([slots, written]) => ({ slots, written }),
      () => null,
    )
    const slot = own ? await own.slots.takeSlot() : windowNumber()
    const key = own?.slots.sessionOf(slot) ?? STORAGE_KEY
    const kept = own ? await own.written.ownSession(key) : slot === 0 ? stored(key) : null
    this.keepSession = own && ((session) => own.written.writeSession(key, session))
    this.slot = slot
    const read = readSession(kept) ?? (slot === 0 || !own ? null : own.slots.freshWindow(stored(STORAGE_KEY)))
    const shared = this.sharedSpaces.value
    const state = read && shared.length ? sameIds(read, shared, read.spaces) : read
    if (isRecord(kept) && holdsRetiredTab(kept.layout))
      unawaited(
        import('./notices.svelte').then(({ gateNote }) =>
          gateNote.show('Chats from other services are gone, so their tabs were closed'),
        ),
      )
    this.layouts.restore()
    this.arriving = state && arrangementIn(state)
    if (!state) {
      await this.loadSpaces()
      this.spacesHeard()
      if (this.activeSpaceId) await this.loadTree()
      await startup.shown()
      markPainted('tree painted')
      if (!this.tabs.length) {
        const first = this.files[0]
        if (first) await this.openFirst(first.path)
      }
      unawaited(this.takeWhatWasLeft(slot))
      return
    }
    this.changeSpaces((all) => (all.length ? all : state.spaces))
    this.positions = new Positions(state.positions ?? {})
    this.closed.restore(state.closed ?? [])
    this.away = state.away ?? []
    this.setsRead = state.sets
    this.right = panels.rightFrom(state.right, state.known)
    if (!this.panelChosen) {
      this.showLeft(panels.leftPanelFrom(state.panel, this.rightHere))
      this.rightPanel = viewport.touch && this.panel ? null : (state.rightPanel ?? null)
    }
    this.lastRight ??= state.lastRight ?? null
    this.activeSpaceId = state.activeSpace ?? this.shownSpaces[0]?.id ?? this.spaces[0]?.id ?? null
    await this.loadSpaces()
    this.spacesHeard()
    if (this.activeSpaceId) await this.loadTree()
    await firstScreen.arm(state, async (front) =>
      front.path === null ? null : ((await ahead.noteAheadPeek(front.path)) ?? readText(front.path)),
    )
    await startup.shown()
    markPainted('tree painted')
    if (state.layout) await this.applyLayout(state.layout, false)
    else if (state.tabs?.length) await this.restoreStrip(state.tabs, state.active ?? 0)
    else {
      for (const path of state.openPaths ?? []) {
        await this.openEntry(path, { activate: samePath(path, state.activePath) })
      }
      this.arriving = null
    }
    for (const tab of this.tabs) tab.reading = false
    if (state.sets !== undefined) unawaited(startup.turn('doors').then(sets))
    this.onePane()
    await this.leaveArchived()
    for (const one of this.closed.stack) unawaited(this.closedWritten(one))
    unawaited(this.takeWhatWasLeft(slot))
    markPainted('active tab painted')
  }
  private async closedWritten(owed: ClosedTab) {
    const { path, dirty, kind } = owed.draft
    if (!dirty || path === null || !holdsWords(kind)) return
    try {
      if (!(await this.opens(path))) return
      const draft = { ...owed.draft, path: this.spelled(path) }
      const land = await this.wordsBack(draft, false)
      const tab = this.closed.landed(owed, () => {
        const back = this.viewOf(land(), this.panes.focusedId, draft)
        if (back.dirty) this.saving.owed(back.note)
        return { back, draft: this.draftOf(back) }
      })
      if (tab) this.leftBehind(tab.back.note)
    } catch (error) {
      log('warn', `session: words of a closed tab stay with it - ${String(error)}`)
    }
  }
  wroteAll(path: string, key: string, words: string) {
    this.closed.wroteAll(path, key, words)
  }
  owedWords(note: NoteDoc) {
    this.saving.owed(note)
  }
  private slot = 0
  get windowSlot(): number {
    return this.slot
  }
  private keepSession: ((session: Session) => Promise<boolean>) | null = null
  private arriving: Layout | null = null
  private async takeWhatWasLeft(slot: number) {
    try {
      const [{ LEAVING_GRACE }, { keysLeft }] = await Promise.all([loadSlots(), loadWritten()])
      if (!(await keysLeft(slot)).length) return
      const { asDrafts, takeSessionsLeft } = await loadSessionsLeft()
      const waiting = await takeSessionsLeft(slot, async (drafts) => {
        const says = async (path: string) =>
          this.documents.find((one) => samePath(one.path, path))?.latest ?? (await readText(path))
        const tabs = await this.tabsFrom(
          await asDrafts(drafts, says, (path) => this.spaceIdAt(path)),
          this.panes.focusedId,
        )
        const ones = new Set(
          this.tabs.filter((tab) => TAB_KINDS[tab.kind].single && this.panes.at(tab.paneId)).map((tab) => tab.kind),
        )
        const taken = firstOnes(tabs, ones).filter((tab) => tab !== null)
        this.tabs = [...this.tabs, ...taken]
        await (await sets()).fileAway(taken)
        this.persist()
        if (!(await this.persisted)) throw new Error('no room to write them down')
      })
      if (waiting) setTimeout(() => void this.takeWhatWasLeft(slot), LEAVING_GRACE)
    } catch (error) {
      log('warn', `session: what another window left stays where it is - ${String(error)}`)
    }
  }
  private async tabsFrom(drafts: Draft[], paneId: string): Promise<Tab[]> {
    const made = [...new Set(await this.tabsAlong(drafts, paneId))].filter((one) => one !== null)
    if (this.panes.at(paneId)) return made
    for (const tab of made) if (tab.paneId === paneId) tab.paneId = this.panes.focusedId
    return made
  }
  private async tabsAlong(drafts: Draft[], paneId: string): Promise<(Tab | null)[]> {
    return this.opened.arranging(async () => {
      const made: (Tab | null)[] = []
      const tabOf = async (written: Draft): Promise<Tab | null> => {
        if (!here(written)) {
          this.putAway({ draft: written, paneId, at: made.length })
          return null
        }
        let draft = written.path ? { ...written, path: this.spelled(written.path) } : written
        if (draft.kind === 'pdf' && draft.path) {
          if (!(await this.opens(draft.path))) return null
          const writable = await this.mayTurn(draft.path)
          const path = await (writable ? this.pageNoteForPdf(draft.path) : this.heldBy(draft.path))
          draft = path
            ? { ...draft, kind: 'pages', path, name: nameOf(path), dirty: false, doc: '' }
            : { ...draft, dirty: false }
        }
        const away = viewport.touch || (!!draft.path && draft.address !== undefined)
        if (draft.kind === 'web' && !isDesktop && away) return null
        if (draft.path && !(await this.opens(draft.path))) {
          log('info', `restore: ${draft.path} is outside every space, so its tab is not put back`)
          return null
        }
        const shared = draft.share ? this.opened.withKey(draft.share) : null
        const same =
          shared && samePath(shared.path, draft.path)
            ? shared
            : draft.share
              ? this.opened.cameBackAs(draft.share)
              : null
        if (same) return this.viewOf(same, paneId, draft)
        const viewOnce = (note: NoteDoc) => {
          const view = this.viewOf(note, paneId, draft)
          return made.find((one) => one?.note === note && one.essential === view.essential) ?? view
        }
        const at = draft.path
        const already = at ? this.opened.at(at) : draft.lent && this.openAs(draft.lent.id)
        const meet = async (open: NoteDoc) => (draft.dirty ? this.wordsMeet(await loadUnwritten(), open, draft) : open)
        if (already) return viewOnce(await meet(already))
        const open = { read: false }
        const back = async (path: string) => (await this.wordsBack({ ...draft, path }))()
        const note =
          (holdsWords(draft.kind) || draft.kind === 'pdf') && at
            ? await this.opened.opening(at, async () => {
                open.read = true
                return draft.dirty
                  ? back(at)
                  : this.fromFile(draft.kind, at, draft.name, draft.seenIn, await ahead.noteAhead(at))
              })
            : this.opened.make({
                kind: draft.kind,
                path: draft.path,
                name: draft.name,
                text: draft.doc,
                dirty: draft.dirty,
                home: draft.space ?? null,
                lent: draft.lent,
                unsent: draft.unsent,
              })
        if (draft.dirty && at && !open.read && holdsWords(draft.kind)) {
          const met = note ? await meet(note) : await this.opened.opening(at, () => back(at))
          return met && viewOnce(met)
        }
        return note ? this.viewOf(note, paneId, draft) : null
      }
      for (const written of drafts) {
        const tab = await tabOf(written)
        made.push(tab)
        const kept = written.twin
        const twin = tab && kept ? await tabOf(kept) : null
        if (tab && twin) this.tuckedBy = { ...this.tuckedBy, [tab.id]: twin }
        if (twin?.note.dirty) this.saving.owed(twin.note)
      }
      for (const tab of made) if (tab?.note.dirty) this.saving.owed(tab.note)
      return made
    })
  }
  private wordsMeet({ wordsOnto }: Awaited<ReturnType<typeof loadUnwritten>>, open: NoteDoc, draft: Draft): NoteDoc {
    const words = unixLines(draft.doc)
    const path = draft.path
    if ((path === null && !draft.lent) || !holdsWords(open.wants)) return open
    if (unixLines(open.latest) === words) return open
    const holds = unixLines(open.latest)
    const merged = wordsOnto(draft, open.kind, holds)
    let met = open
    if (merged === null || open.live.holdingBack) {
      met = this.opened.make({
        kind: draft.kind,
        path: null,
        name: draft.name,
        text: words,
        dirty: true,
        home: path === null ? null : this.spaceIdAt(path),
      })
    } else if (merged !== holds) {
      if (path !== null) unawaited(invoke('snapshot_note', { path, content: holds }).catch(() => undefined))
      open.replace(merged)
    }
    if (draft.share !== undefined) this.opened.cameBack(draft.share, met)
    return met
  }
  private spaceIdAt(path: string): string | null {
    return spaceHolding(this.spaces, path)?.id ?? null
  }
  private async wordsBack(draft: Draft & { path: string }, shown = true): Promise<() => NoteDoc> {
    const unwritten = await loadUnwritten()
    const back = await unwritten.cameBack(draft, {
      shown,
      read: (one) => readText(one),
      keepVersion,
      spaceOf: (one) => this.spaceIdAt(one),
      gone: (one) => this.goneFrom(draft.seenIn, one),
    })
    return () => {
      const open = back.path === null ? null : this.opened.at(back.path)
      if (open) return back.dirty ? this.wordsMeet(unwritten, open, draft) : open
      const note = this.opened.make({
        kind: draft.kind,
        path: back.path,
        name: draft.name,
        text: back.text,
        dirty: back.dirty,
        home: back.home,
        seenIn: draft.seenIn,
      })
      note.onDisk = back.onDisk
      if (draft.share !== undefined) this.opened.cameBack(draft.share, note)
      return note
    }
  }
  private async fromFile(
    kind: TabKind,
    path: string,
    name: string,
    seenIn: SeenIn,
    early?: string | null,
  ): Promise<NoteDoc | null> {
    const read = await this.readAs(kind, path, seenIn, early)
    if (read.kind === 'gone') return null
    if (read.kind === 'text') return this.opened.make({ kind, path, name, text: read.text, dirty: false })
    return this.opened.make({ kind, path, name, text: '', dirty: false, waits: 'folder', seenIn })
  }
  private async readAs(kind: TabKind, path: string, seenIn: SeenIn, early: string | null = null): Promise<Read> {
    if (kind === 'pdf') {
      const text = await this.paperText(path)
      if (text !== null) return { kind: 'text', text }
      const { kind } = await this.lookAt(path, seenIn)
      return { kind: kind === 'gone' ? 'gone' : 'unread' }
    }
    const read: Read = early === null ? await this.lookAt(path, seenIn) : { kind: 'text', text: early }
    if (read.kind !== 'text' || !TAB_KINDS[kind].plane) return read
    const { parseAhead } = await import('@orden/markdown/canvas')
    return parseAhead(read.text) ? read : { kind: 'unread' }
  }
  async lookAt(path: string, seenIn: SeenIn): Promise<Read> {
    const read = await look(path)
    return read.kind !== 'gone' || (await this.goneFrom(seenIn, path)) ? read : { kind: 'unread' }
  }
  async goneFrom(seenIn: SeenIn, path: string): Promise<boolean> {
    const root = spaceHolding(this.spaces, path)?.root
    if (root === undefined) return !(await fileThere(path)) && (await fileThere(folderOf(path)))
    const look = await lookedAt(
      () => rootIdentity(root),
      async () => ((await fileThere(path)) ? null : {}),
    )
    return look !== null && absentFrom(seenIn, look.now, ONE) !== null
  }
  private async seeFolder(note: NoteDoc) {
    const { path } = note
    const root = path === null || note.waits !== null ? undefined : spaceHolding(this.spaces, path)?.root
    if (path === null || root === undefined) return
    const look = await lookedAt(
      () => rootIdentity(root),
      async () => ((await onDisk(path)) ? {} : null),
    )
    if (!look || !samePath(note.path, path)) return
    note.seenIn = look.now
    this.scheduleSession()
  }
  private viewOf(note: NoteDoc, paneId: string, draft: Draft): Tab {
    const tab = new Tab(note, paneId)
    tab.cursor = draft.cursor
    tab.scroll = draft.scroll
    tab.anchor = draft.anchor
    tab.folds = draft.folds
    tab.reading = draft.reading === true
    if (draft.source !== undefined) tab.source = draft.source
    tab.page = draft.page
    tab.zoom = draft.zoom
    tab.address = draft.address
    tab.apart = draft.apart ?? null
    tab.behind = draft.behind ?? null
    const becameDraft = note.path === null && draft.path !== null
    if (draft.essential && !becameDraft && this.stillEssential(draft.essential)) tab.essential = draft.essential
    return tab
  }
  essentialsOf(root: string): string[] {
    return this.bookmarks.of(root).flatMap((one) => (one.kind === 'note' ? [insideSpace(root, one.path)] : []))
  }
  private stillEssential(path: string): boolean {
    const space = spaceHolding(this.spaces, path)
    return space === null || this.essentialsOf(space.root).some((one) => samePath(one, path))
  }
  private async restoreStrip(drafts: Draft[], active: number) {
    const paneId = this.panes.focusedId
    const restored = await this.tabsFrom(drafts, paneId)
    const shown = restored[active] ?? restored[0]
    this.panes.activate(shown?.paneId ?? paneId, shown?.id ?? null)
    this.tabs = [...restored, ...this.tabs.filter((tab) => !restored.some((one) => one.note === tab.note))]
    this.arriving = null
  }
  async applyLayout(layout: Layout, asked = true, ended?: () => void) {
    await this.opened.arranging(async () => {
      this.arrange(await this.built(layout), layout, asked)
      ended?.()
    })
  }
  async built(layout: Layout): Promise<{ frame: Frame; made: Tab[] }> {
    const showing = emptyMap<string | null>()
    const made: Tab[] = []
    const ones = new Set<string>()
    for (const draft of panesOf(layout.frame)) {
      const along = firstOnes(await this.tabsAlong(draft.tabs, draft.id), ones)
      const tabs = [...new Set(along)].filter((one) => one !== null)
      const order = (draft.recent ?? []).flatMap((at) => {
        const one = along[at]
        return one ? [one.id] : []
      })
      this.panes.recall(order)
      const shown =
        along[draft.active] ??
        (order.length
          ? tabs.find(
              (one) =>
                one.id ===
                successor(
                  tabs.map((tab) => tab.id),
                  order,
                ),
            )
          : undefined) ??
        along.slice(draft.active).find((one) => one !== null)
      showing.set(draft.id, (shown ?? tabs.at(-1))?.id ?? null)
      made.push(...tabs)
    }
    let frame: Frame = frameOf(layout.frame, (draft) => showing.get(draft.id) ?? null)
    for (const empty of panesIn(frame)) {
      if (!made.some((tab) => tab.paneId === empty.id)) frame = withoutPane(frame, empty.id)
    }
    return { frame, made }
  }
  private arrange({ frame, made }: { frame: Frame; made: Tab[] }, layout: Layout, asked: boolean) {
    const aside = this.tabs.filter((tab) => !this.panes.at(tab.paneId))
    const open = this.tabs.filter((tab) => !aside.includes(tab))
    const rescued = asked ? open.filter((tab) => tab.dirty) : open
    const inFront = asked ? null : this.active
    if (asked) {
      const batch = Date.now()
      for (const tab of open) {
        if (rescued.includes(tab) || made.some((one) => one.note === tab.note)) continue
        if (worthReopening(tab)) {
          const at = Math.max(this.tabsIn(tab.paneId).indexOf(tab), 0)
          this.closed.record({ draft: this.draftOf(tab), paneId: tab.paneId, at, batch })
        }
        webPages().forget(tab.id)
      }
    }
    this.tabs = [...made, ...aside]
    if (!asked) this.arriving = null
    this.panes.restore(frame, layout.focused)
    if (asked || !this.panelChosen) this.showLeft(panels.leftPanelFrom(layout.panel, this.rightHere))
    this.panelChosen = false
    for (const tab of rescued) {
      if (made.some((one) => one.note === tab.note)) continue
      tab.paneId = this.panes.focusedId
      this.tabs = this.placed(tab, this.panes.focusedId, null)
    }
    const still =
      inFront && (this.tabs.includes(inFront) ? inFront : this.tabs.find((one) => one.note === inFront.note))
    if (still) this.activeTabId = still.id
    else if (!this.activeTabId && this.tabs.length) {
      this.activeTabId = this.panes.successorOf(this.tabsIn(this.panes.focusedId).map((one) => one.id))
    }
    this.onePane()
    webPages().keepOnly(this.tabs.map((tab) => tab.id))
    this.persist()
  }
  layout(frame = this.panes.frame, focused = this.panes.focusedId, panel = this.panel): Layout {
    this.flush()
    return {
      frame: frameDraft(frame, (pane) => {
        const tabs = this.heldIn(pane.id).filter((tab) => !tab.inPrivate && !readOnly(tab))
        const ids = tabs.map((tab) => tab.id)
        const shown = pane.activeTabId ?? this.panes.lastOf(ids)
        return {
          tabs: tabs.map((tab) => this.draftOf(tab)),
          recent: this.panes.used.flatMap((id) => {
            const at = ids.indexOf(id)
            return at < 0 ? [] : [at]
          }),
          active: tabs.findIndex((tab) => tab.id === shown),
        }
      }),
      focused,
      panel,
    }
  }
  private draftOf(tab: Tab): Draft {
    const twin = this.tuckedBy[tab.id]
    return {
      ...(twin ? { twin: this.draftOf(twin) } : {}),
      kind: tab.note.wants,
      path: tab.path,
      name: tab.name,
      doc: tab.path === null || tab.dirty ? tab.doc : '',
      dirty: tab.dirty,
      ...(tab.dirty && tab.path !== null && tab.note.onDisk !== null ? { base: tab.note.onDisk } : {}),
      cursor: tab.cursor ?? 0,
      scroll: tab.scroll ?? 0,
      anchor: tab.anchor,
      ...(tab.folds?.length ? { folds: tab.folds } : {}),
      share: tab.note.key,
      ...(tab.reading ? { reading: true } : {}),
      ...(tab.note.wants === 'note' ? { source: tab.source } : {}),
      ...(tab.page === undefined ? {} : { page: tab.page }),
      ...(tab.zoom === undefined ? {} : { zoom: tab.zoom }),
      ...(tab.address === undefined ? {} : { address: tab.address }),
      ...(tab.path === null && tab.apart !== null ? { apart: tab.apart } : {}),
      ...(tab.path === null && tab.behind !== null ? { behind: tab.behind } : {}),
      ...(tab.path === null && tab.note.home !== null ? { space: tab.note.home } : {}),
      ...(tab.path === null && tab.note.lent !== null ? lentDraft(tab.note, tab.note.lent) : {}),
      ...(tab.essential !== null ? { essential: tab.essential } : {}),
      ...(tab.note.seenIn !== null ? { seenIn: tab.note.seenIn } : {}),
    }
  }
  private closedWith(stack: ClosedTabs['stack'], note: NoteDoc): ClosedTabs['stack'] {
    note.flush()
    const paneId = this.panes.focusedId
    const draft = this.draftOf(new Tab(note, paneId))
    const listed = stack.some((one) => one.draft.share === note.key)
    if (!listed) return [...stack, { draft, paneId, at: 0 }]
    return stack.map((one) => (one.draft.share === note.key ? { ...one, draft } : one))
  }
  private closedNow(): ClosedTabs['stack'] {
    const inTabs = new Set(this.tabs.map((tab) => tab.note.key))
    const closed = this.closed.stack.map((one) => (inTabs.has(one.draft.share ?? '') ? wordless(one) : one))
    return this.documents
      .filter((note) => note.dirty && here(note) && (!isDraft(note) || hasWords(note)))
      .filter((note) => !inTabs.has(note.key))
      .reduce((stack, note) => this.closedWith(stack, note), closed)
  }
  get persisted(): Promise<boolean> {
    return wordsKept()
  }
  persist() {
    this.session.cancel()
    this.putOthersAway()
    if (this.keepSession === null) return
    const state: Session = {
      spaces: this.spaces,
      activeSpace: this.activeSpaceId,
      layout: this.arriving ? arrivingWith(this.arriving, this.layout()) : this.layout(),
      panel: this.panel,
      right: [...this.right],
      known: [...panels.PANELS],
      ...(this.rightPanel ? { rightPanel: this.rightPanel } : {}),
      ...(this.lastRight ? { lastRight: this.lastRight } : {}),
      positions: this.positions.all,
      closed: this.closedNow(),
      ...(this.away.length ? { away: this.away } : {}),
      sets: this.setsWritten(),
    }
    keepsWords(this.keepSession(state))
    if (this.slot !== 0 || this.arriving) return
    const reads = this.tabs.filter((tab) => tab.path && !tab.dirty && holdsWords(tab.kind))
    const front = this.active
    ahead.plan({
      root: this.activeSpace?.root ?? null,
      options: this.treeOptions,
      notes: [...reads.filter((tab) => tab === front), ...reads.filter((tab) => tab !== front)]
        .map((tab) => tab.path)
        .filter((path) => path !== null),
    })
  }
  setsRead: unknown
  setsWritten = (): unknown => this.setsRead
  scheduleSession() {
    this.session()
  }
  noteView(id: string, cursor: number, scroll: number, anchor?: number, line?: number, folds?: readonly FoldLines[]) {
    const tab = this.tabs.find((one) => one.id === id)
    if (!tab) return
    if (tab.line !== line) tab.line = line
    if (tab.cursor === cursor && tab.scroll === scroll && tab.anchor === anchor && sameFolds(tab.folds, folds)) {
      return
    }
    tab.cursor = cursor
    tab.scroll = scroll
    tab.anchor = anchor
    tab.folds = folds?.length ? folds : undefined
    if (tab.path) this.positions.remember(tab.path, cursor, scroll, anchor, folds)
    this.scheduleSession()
  }
  notePlace(id: string, scroll: number, anchor: number) {
    const tab = this.tabs.find((one) => one.id === id)
    if (!tab) return
    this.noteView(id, tab.cursor ?? 0, scroll, anchor, tab.line)
  }
  toggleReading(tabId: string = this.activeTabId ?? '') {
    const tab = this.tabs.find((one) => one.id === tabId)
    if (tab?.kind !== 'note') return
    tab.reading = !tab.reading
    this.scheduleSession()
  }
  openBlank(name = UNTITLED, doc = '', home: string | null = this.activeSpaceId) {
    const note = this.document({ kind: 'note', path: null, name, text: doc, dirty: !!doc, home })
    this.add(new Tab(note, this.panes.focusedId))
    this.showNote()
    if (doc) void this.placeAtHome(note)
  }
  private async placeAtHome(note: NoteDoc): Promise<void> {
    await this.saving.place(note, this.draftHome(note.home), draftFile(note)).catch((error: unknown) => {
      log('warn', `a new draft was not written where it goes: ${String(error)}`)
    })
  }
  async newCanvas() {
    const { blankCanvas } = await import('@orden/markdown/canvas')
    this.openUnsaved('canvas', blankCanvas())
  }
  async newPages() {
    const { blankPages } = await import('@orden/markdown/pages')
    const { modes } = await import('../../modes/src/api')
    this.openUnsaved('pages', blankPages(modes.pagesPaper))
  }
  openUnsaved(
    kind: 'note' | 'canvas' | 'pages' | 'terminal' | 'explorer' | 'pass' | 'time' | 'settings' | 'import',
    text: string,
    name = UNTITLED,
    beside: string | null = null,
    activate = true,
  ): Tab {
    const file = this.document({
      kind,
      path: null,
      name,
      text,
      dirty: false,
      home: this.activeSpaceId,
    })
    const tab = this.add(new Tab(file, this.panes.focusedId), activate, beside)
    if (activate) {
      this.showNote()
      this.dropScaffolding(tab)
    }
    this.persist()
    return tab
  }
  openReadOnly(name: string, text: string): Tab {
    const held = this.tabs.find((one) => readOnly(one) && one.name === name)
    if (held) {
      this.activate(held.id)
      return held
    }
    const note = this.document({ kind: 'note', path: null, name, text, dirty: false })
    note.reads = true
    const tab = this.add(new Tab(note, this.panes.focusedId))
    tab.reading = true
    this.showNote()
    this.persist()
    return tab
  }
  openShared(item: { id: string; name: string; path: string }, text: string) {
    const { who } = account
    if (who === null) return
    const kept = syncStore()
    const existing =
      this.openAs(item.id) ?? this.documents.find((one) => one.path !== null && kept?.idOf(one.path) === item.id)
    if (existing) {
      this.showTab(existing)
      return
    }
    const note = this.document({
      kind: sharedKind(item.path),
      path: null,
      name: item.name,
      text,
      dirty: false,
      lent: { id: item.id, to: who },
    })
    const tab = new Tab(note, this.panes.focusedId)
    this.add(tab)
    this.dropScaffolding(tab)
    this.showNote()
  }
  showingShared(id: string): boolean {
    return this.openAs(id) !== undefined
  }
  closeShared(id: string) {
    this.closeEach(this.tabs.filter((one) => one.note.shared === id).map((tab) => tab.id))
  }
  private openAs(id: string): NoteDoc | undefined {
    return this.documents.find((one) => one.shared === id && here(one))
  }
  private putAway(one: ClosedTab) {
    const { doc, dirty, lent } = one.draft
    if (!lent) return
    const to = account.ownerNow(lent.to)
    const same = ({ shut, draft }: ClosedTab) =>
      !shut === !one.shut && draft.lent?.id === lent.id && account.ownerNow(draft.lent.to) === to
    if (!dirty && this.away.some(same)) return
    const rest = this.away.filter((kept) => !same(kept) || (kept.draft.dirty && kept.draft.doc !== doc))
    this.away = [...rest, one]
  }
  private putOthersAway() {
    const tabs = this.tabs.filter((tab) => tab.path === null && !here(tab.note))
    const { stack } = this.closed
    const mine = stack.filter(({ draft }) => here(draft))
    if (!tabs.length && mine.length === stack.length) return
    this.saving.wordsNow()
    for (const one of stack) if (!mine.includes(one)) this.putAway({ ...one, shut: true })
    for (const tab of tabs) {
      const at = Math.max(this.tabsIn(tab.paneId).indexOf(tab), 0)
      this.putAway({ draft: this.draftOf(tab), paneId: tab.paneId, at })
    }
    this.closed.restore(mine)
    this.closeEach(
      tabs.map((tab) => tab.id),
      false,
    )
  }
  private readonly bringBack = oneAtATime(async () => {
    for (const one of this.away) {
      const { shut, ...closed } = one
      const { lent } = one.draft
      if (!here(one.draft) && lent && account.comesBack(lent.to)) continue
      const draft = here(one.draft) ? one.draft : unlent(one.draft)
      if (draft && shut) this.closed.record({ ...closed, draft })
      else if (draft && !(await this.tabBack({ ...closed, draft }, {}))) continue
      this.away = this.away.filter((kept) => kept !== one)
    }
    this.persist()
  })
  async sharedFor() {
    if (!this.restored) return
    this.putOthersAway()
    this.away = this.away.filter(({ draft: { lent } }) => !lent || !account.isGone(lent.to))
    this.persist()
    await this.bringBack()
  }
  private document(start: DocumentStart): NoteDoc {
    return this.opened.make(start)
  }
  outside(path: string): boolean {
    return spaceHolding(this.spaces, path) === null
  }
  private async opens(path: string): Promise<boolean> {
    if (!this.outside(path)) return true
    return invoke('file_there', { path }).then(
      () => true,
      () => false,
    )
  }
  async draftHome(home: string | null = null): Promise<string> {
    if (!this.activeSpace) await this.loadSpaces()
    const here = (this.spaces.find((one) => one.id === home) ?? this.activeSpace)?.root
    if (here !== undefined) return here
    return await this.adoptSpace('Notes')
  }
  keepUnsavedUnder(path: string) {
    for (const note of this.documents) {
      if (note.path !== null && within(path, note.path) !== null && note.holdsOwn) this.keepAsDraft(note)
    }
  }
  fileWentFrom(note: NoteDoc) {
    if (note.holdsOwn) {
      this.keepAsDraft(note)
      return
    }
    note.letGo()
    this.opened.unhold((one) => one === note)
    this.closeEach(this.tabs.filter((tab) => tab.note === note).map((tab) => tab.id))
  }
  keepAsDraft(note: NoteDoc) {
    note.home = this.spaceOf(note)
    note.path = null
    note.onDisk = null
    note.unlanded()
    this.leftBehind(note)
    this.scheduleSession()
  }
  spaceOf(note: NoteDoc): string | null {
    const path = note.path
    if (path === null) return note.home ?? this.activeSpaceId
    const holding = spaceHolding(this.spaces, path)
    return holding?.id ?? this.activeSpaceId
  }
  born(path: string) {
    this.showEntry(this.freshEntry(path, false))
    this.remember(path)
  }
  touched(path: string) {
    if (this.entryAt(path)) return
    const folder = folderOf(path)
    if (samePath(folder, this.tree?.path) || this.entryAt(folder)?.is_dir) this.born(path)
  }
  private otherOne(tab: Tab): Tab | null {
    if (!TAB_KINDS[tab.kind].single || !this.panes.at(tab.paneId)) return null
    return this.tabs.find((other) => other.id !== tab.id && this.isHere(other, tab.kind)) ?? null
  }
  private isHere(tab: Tab, kind: TabKind): boolean {
    return tab.kind === kind && this.panes.at(tab.paneId) !== null
  }
  tabHere(match: (tab: Tab) => boolean): Tab | null {
    return this.tabs.find((tab) => this.panes.at(tab.paneId) !== null && match(tab)) ?? null
  }
  singleHere(kind: TabKind): Tab | null {
    return this.tabHere((tab) => tab.kind === kind)
  }
  private add(tab: Tab, activate = true, opener: string | null = null): Tab {
    const chosen = this.chosenFor(tab)
    const one = this.otherOne(tab)
    if (one) {
      if (activate) this.panes.activate(one.paneId, one.id)
      return one
    }
    const coming = this.essentialsComing.findIndex((path) => samePath(tab.path, path))
    if (coming >= 0) tab.essential = this.essentialsComing.splice(coming, 1)[0] ?? null
    const chosenOn = activate ? chosen : null
    if (chosenOn) {
      this.tabs = this.placed(tab, tab.paneId, this.tabsIn(tab.paneId).indexOf(chosenOn))
    } else if (opener === null) this.tabs = [...this.tabs, tab]
    else {
      const previous = this.besideLast?.opener === opener ? this.besideLast.tab : null
      this.besideLast = { opener, tab: tab.id }
      this.tabs = this.placed(tab, tab.paneId, besideAt(this.tabsIn(tab.paneId), opener, previous))
    }
    if (activate) this.panes.activate(tab.paneId, tab.id)
    if (chosenOn) this.close(chosenOn.id, false)
    return tab
  }
  newTab(paneId: string = this.panes.focusedId) {
    this.focusPane(paneId)
    if (hiddenKinds.offers('web')) this.openWebsite()
    else this.deselect(paneId)
  }
  chosenOn(tabId: string) {
    this.choosing = { id: tabId, used: this.panes.used }
  }
  forgetChoice() {
    this.choosing = null
  }
  private chosenFor(tab: Tab): Tab | null {
    const was = this.choosing
    this.choosing = null
    if (was?.used !== this.panes.used) return null
    const { id } = was
    const chosenOn = this.tabs.find((one) => one.id === id)
    const inFront = this.panes.at(tab.paneId)?.activeTabId === id
    return chosenOn?.paneId === tab.paneId && inFront && this.isNewTab(chosenOn) ? chosenOn : null
  }
  isNewTab(tab: Tab): boolean {
    return tab.nowhere && !tab.inPrivate && !webPages().addressOf(tab.id)
  }
  closeLeftBlank() {
    const here = this.activeTabId
    for (const tab of this.tabs) {
      if (tab.id === here || !this.isNewTab(tab) || webPages().typedInto(tab.id)) continue
      if (tab.id in agentMarks.opened) continue
      if (this.panes.at(tab.paneId) && this.tabsIn(tab.paneId).length === 1) continue
      this.close(tab.id, false)
    }
  }
  private openedFrom(how: OpenHow, paneId: string): string | null {
    return how.beside ? (this.panes.at(paneId)?.activeTabId ?? null) : null
  }
  onePane() {
    if (viewport.touch) this.collapsePanes()
  }
  openView(words: string, name: string, path: string | null, how: OpenHow = {}, kind?: 'channel'): Tab {
    const file = this.document({ kind: kind ?? 'view', path, name, text: words, dirty: false })
    const tab = new Tab(file, this.panes.focusedId)
    this.arrive(tab, how)
    if (how.activate !== false) this.showNote()
    if (path !== null) this.remember(path)
    this.persist()
    return tab
  }
  openGraph() {
    const paneId = this.panes.focusedId
    const existing = this.tabs.find((tab) => tab.kind === 'graph' && tab.paneId === paneId)
    if (existing) this.panes.activate(paneId, existing.id)
    else {
      const note = this.document({
        kind: 'graph',
        path: null,
        name: 'Graph',
        text: '',
        dirty: false,
      })
      this.add(new Tab(note, paneId))
    }
    this.persist()
  }
  private settingsAsked = false
  openSettings() {
    if (!this.restored) {
      this.settingsAsked = true
      return
    }
    const open = this.settingsTab
    if (open) {
      this.activate(open.id)
      return
    }
    this.openUnsaved('settings', '', 'Settings')
  }
  closeSettings() {
    this.settingsAsked = false
    const open = this.settingsTab
    if (open) this.close(open.id, false)
  }
  get settingsTab(): Tab | null {
    return this.singleHere('settings')
  }
  get settingsShown(): boolean {
    const tab = this.settingsTab
    return tab !== null && this.panes.at(tab.paneId)?.activeTabId === tab.id
  }
  openChat(thread?: string, name = 'New chat'): string {
    const was = thread ? this.tabs.find((one) => this.isHere(one, 'chat') && one.address === thread) : null
    const tab =
      was ?? new Tab(this.document({ kind: 'chat', path: null, name, text: '', dirty: false }), this.panes.focusedId)
    if (was) this.panes.activate(was.paneId, was.id)
    else {
      tab.address = thread
      this.add(tab)
    }
    this.persist()
    return tab.id
  }
  async openPdf(asked: string, page: number | null = null, how: OpenHow = {}) {
    unawaited(surfaceLoad('pages').catch(() => undefined))
    const path = this.spelled(asked)
    const held = isPagesTarget(path) ? path : await this.heldBy(path)
    if (held) {
      if (held !== path) this.lockedLikeItsPaper(held, path)
      await this.openPages(held, page, how)
      return
    }
    if (!(await this.mayTurn(path))) {
      await this.openPaper(path, page, how)
      return
    }
    const pageNote = await this.pageNoteForPdf(path)
    if (!pageNote) {
      await unread(path)
      return
    }
    await this.openPages(pageNote, page, how)
  }
  private async heldBy(path: string): Promise<string | null> {
    return (await services().pdfPages()).heldBy(path, this.rootHolding(path))
  }
  private async mayTurn(path: string): Promise<boolean> {
    const { canWriteAt } = await import('../../sharing/src/api')
    return canWriteAt(path)
  }
  private async openPaper(path: string, page: number | null, how: OpenHow) {
    const tab = this.showTab(
      await this.opened.opening(path, async () => {
        const text = await this.paperText(path)
        if (text === null) return unread(path).then(() => null)
        const file = this.document({ kind: 'pdf', path, name: nameOf(path), text, dirty: false })
        const tab = new Tab(file, this.panes.focusedId)
        if (page !== null) tab.page = page
        this.arrive(tab, how)
        this.remember(path)
        this.persist()
        return file
      }),
      how,
    )
    if (tab && page !== null && tab.page !== page) this.gotoPage = { path, page }
  }
  private async paperText(path: string): Promise<string | null> {
    const { asItself } = await services().pdfPages()
    return asItself(path).catch((error: unknown) => {
      log('error', `open PDF as itself: ${path} - ${String(error)}`)
      return null
    })
  }
  pageNoteForPdf(asked: string): Promise<string | null> {
    const path = this.spelled(asked)
    const existing = this.pdfPageNotes.get(path)
    if (existing) return existing
    const making = this.turning(path)
      .then(({ pdf, root, move }) => pdf.asPageNote(path, root, move))
      .then((note) => this.lockedLikeItsPaper(note, path))
      .catch((error: unknown) => {
        log('error', `open PDF as notebook: ${path} - ${String(error)}`)
        return null
      })
    this.pdfPageNotes.set(path, making)
    void making.finally(() => this.pdfPageNotes.delete(path))
    return making
  }
  private lockedLikeItsPaper(note: string, pdf: string): string {
    const root = this.rootHolding(note)
    for (const paper of [pdf, `${note}.pdf`]) this.protection.copied(paper, note, root, root)
    return note
  }
  private async turning(path: string) {
    if (!(await this.mayTurn(path))) throw new Error(`${path} is in a space shared to be read`)
    const pdf = await services().pdfPages()
    const move = (one: string, to: string) => this.renameFile(one, to, false, true)
    return { pdf, root: this.rootHolding(path), move }
  }
  async openCanvas(asked: string, how: OpenHow = {}) {
    const path = this.spelled(asked)
    this.showTab(await this.opened.opening(path, () => this.openPlane(path, how)), how)
  }
  showTab(note: NoteDoc | null, how: OpenHow = {}): Tab | null {
    if (!note) return null
    const tab = this.tabHere((one) => one.note === note) ?? this.viewHere(note, how)
    if (!how.preview) this.keep(tab.id)
    if (how.activate !== false) {
      this.activeTabId = tab.id
      this.showNote()
    }
    return tab
  }
  private viewHere(note: NoteDoc, how: OpenHow): Tab {
    const tab = this.tabOn(note)
    this.arrive(tab, how)
    this.persist()
    return tab
  }
  private tabOn(note: NoteDoc): Tab {
    const tab = new Tab(note, this.panes.focusedId)
    if (note.path === null) return tab
    this.walked(tab, note.path)
    this.placeAt(tab, note.path)
    this.remember(note.path)
    return tab
  }
  private arrive(tab: Tab, how: OpenHow) {
    const activate = how.activate !== false
    const here = this.replacedHere(how)
    this.add(tab, activate, this.openedFrom(how, tab.paneId))
    if (here) this.takePlaceOf(here, tab)
    else if (how.preview && !viewport.touch) this.previewIn(tab)
    if (activate) this.dropScaffolding(tab)
  }
  private replacedHere(how: OpenHow): Tab | null {
    if (!viewport.touch || !how.preview || how.activate === false) return null
    const tab = this.showing(this.panes.focusedId)
    return tab && tab.path !== null && tab.essential === null && TAB_KINDS[tab.kind].fileDocument ? tab : null
  }
  private takePlaceOf(was: Tab, tab: Tab) {
    const at = this.tabsIn(was.paneId).findIndex((one) => one.id === was.id)
    this.tabs = this.placed(tab, tab.paneId, at)
    this.close(was.id, false)
  }
  private replaceablePreview(): Tab | null {
    return (
      this.tabs.find(
        (tab) =>
          tab.id === this.previewTabId &&
          !tab.dirty &&
          tab.paneId === this.panes.focusedId &&
          !this.opened.glancedAt(tab.note) &&
          !this.tabs.some((one) => one.id !== tab.id && one.note === tab.note),
      ) ?? null
    )
  }
  private previewIn(tab: Tab) {
    const was = this.replaceablePreview()
    if (was && was.id !== tab.id) {
      const at = this.tabsIn(was.paneId).findIndex((one) => one.id === was.id)
      this.tabs = this.placed(tab, tab.paneId, at)
      this.close(was.id, false)
    }
    this.previewTabId = tab.id
  }
  private async openPlane(path: string, how: OpenHow): Promise<NoteDoc | null> {
    const text = await readText(path)
    if (text === null) return unread(path).then(() => null)
    const { parseAhead } = await import('@orden/markdown/canvas')
    if (!parseAhead(text)) return unread(path).then(() => null)
    await waited()
    const file = this.document({ kind: 'canvas', path, name: nameOf(path), text, dirty: false })
    const tab = new Tab(file, this.panes.focusedId)
    this.arrive(tab, how)
    links.canvasRead(path, text)
    this.remember(path)
    this.persist()
    return file
  }
  async openWeb(asked: string, how: OpenHow = {}) {
    const path = this.spelled(asked)
    const held = this.opened.at(path)
    if (held) {
      if (await this.handedOut(path)) {
        this.closeEach(
          this.tabs.filter((one) => one.note === held).map((tab) => tab.id),
          false,
        )
        return
      }
      this.showTab(held, how)
      return
    }
    if (isDesktop) {
      const { sites } = services()
      if (await sites.heldElsewhere(path)) {
        if (how.activate !== false) unawaited(sites.showElsewhere(path))
        return
      }
    }
    if (!isWebTarget(path) && !(await import('../../sharing/src/api')).canWriteAt(path)) {
      await this.browseOldWebsite(path, how)
      return
    }
    const opening = isWebTarget(path) ? path : await services().sites.asShortcut(this, path)
    if (opening === null) {
      await this.open(path, how)
      return
    }
    this.showTab(await this.opened.opening(opening, () => this.openSite(opening, how)), how)
  }
  private async browseOldWebsite(path: string, how: OpenHow) {
    const text = await readText(path)
    const url = await services().sites.webUrlOf(text)
    if (url === null) {
      await this.open(path, how)
      return
    }
    this.remember(path)
    if (!isDesktop || this.openPage(url, how.activate === false ? 'behind' : 'plain') === null) await openExternal(url)
  }
  private async handedOut(path: string): Promise<boolean> {
    if (isDesktop) return false
    const text = await readText(path)
    const said = readWebFile(path, text)
    if (!said) return false
    await openExternal(said.url)
    this.remember(path)
    return true
  }
  private async openSite(opening: string, how: OpenHow): Promise<NoteDoc | null> {
    const text = await readText(opening)
    const said = readWebFile(opening, text)
    if (said === null && /\.webloc$/i.test(opening.trim())) return unread(opening).then(() => null)
    if (!isDesktop && (said || viewport.touch)) {
      if (said) await openExternal(said.url)
      this.remember(opening)
      return null
    }
    const file = this.document({
      kind: 'web',
      path: opening,
      name: nameOf(opening),
      text: text ?? '',
      dirty: false,
    })
    const tab = new Tab(file, this.panes.focusedId)
    if (said) tab.address = said.url
    webPages().named(tab.id, said?.url ?? null, said?.title ?? shownName(nameOf(opening)))
    this.arrive(tab, how)
    this.remember(opening)
    this.persist()
    return file
  }
  async convertWebsites(): Promise<number> {
    const root = this.activeSpace?.root
    if (!root || !(await import('../../sharing/src/api')).canWriteAt(root)) return 0
    return services().sites.convertWebsites(this)
  }
  openWebsite(inPrivate = false) {
    if (viewport.touch) return
    const file = this.document({
      kind: 'web',
      path: null,
      name: 'New tab',
      text: '',
      dirty: false,
      home: this.activeSpaceId,
    })
    const tab = new Tab(file, this.panes.focusedId)
    tab.inPrivate = inPrivate
    webPages().privately(tab.id, inPrivate)
    this.add(tab)
    this.dropScaffolding(tab)
    this.showNote()
    this.persist()
  }
  openPage(
    url: string,
    ask: TabAsk = 'plain',
    opener?: string,
    kept?: { apart: string | null; inPrivate: boolean },
  ): string | null {
    if (viewport.touch) return null
    const back = ask === 'behind' && !viewport.touch
    const from = this.tabs.find((one) => one.id === opener)
    const pane = from?.paneId ?? this.panes.focusedId
    const source = from ?? this.active
    const file = this.document({
      kind: 'web',
      path: null,
      name: plainOrigin(url),
      text: '',
      dirty: false,
      home: source ? this.spaceOf(source.note) : this.activeSpaceId,
    })
    const tab = new Tab(file, pane)
    tab.address = url
    const pages = webPages()
    pages.named(tab.id, url, plainOrigin(url))
    tab.inPrivate = kept ? kept.inPrivate : from?.inPrivate === true
    pages.privately(tab.id, tab.inPrivate)
    tab.apart = kept ? kept.apart : from ? apartOf(from) : null
    tab.behind = from ? (from.path ?? from.behind) : null
    this.add(tab, !back, from?.id ?? this.openedFrom(howFor(ask), pane))
    if (!back) {
      this.showNote()
      this.dropScaffolding(tab)
    }
    this.persist()
    return tab.id
  }
  async createWebsite(folder?: string, named?: string) {
    if (viewport.touch) return
    const dir = folder ?? this.activeSpace?.root
    if (!dir || !(await this.takesWritesAt(dir))) return
    if (named === undefined && this.startNaming('web', dir)) return
    const path = await services().sites.newSite(this, dir, named)
    if (path === null) return
    this.undone.record({ kind: 'create', path })
    await this.loadTree()
    await this.openWeb(path)
  }
  webAddressOf(tab: Tab): string | null {
    if (tab.kind !== 'web' || tab.path === null) return null
    return readWebFile(tab.path, tab.doc)?.url ?? null
  }
  async webAimed(tab: Tab, url: string) {
    await services().sites.aimed(this, tab, url)
  }
  webWalked(tab: Tab, url: string) {
    if (tab.address === url) return
    if (tab.nowhere && !webPages().of(tab.id).title) tab.name = plainOrigin(url)
    tab.address = url
    this.scheduleSession()
  }
  private readonly keeping = new Set<string>()
  private readonly placing = new Map<string, Promise<string | null>>()
  savedFirst(tab: Tab): Promise<string | null> {
    if (tab.path !== null) return Promise.resolve(tab.path)
    const going = this.placing.get(tab.id) ?? this.save(tab).finally(() => this.placing.delete(tab.id))
    this.placing.set(tab.id, going)
    return going
  }
  webNamed(tab: Tab, title: string) {
    if (tab.kind !== 'web' || tab.path !== null) return
    const named = title.trim()
    if (named && tab.name !== named) tab.name = named
  }
  async save(tab: Tab, folder?: string, file?: string, unasked = false): Promise<string | null> {
    if (!isUnsaved(tab.note) || tab.inPrivate || this.keeping.has(tab.id)) return null
    this.keep(tab.id)
    this.keeping.add(tab.id)
    try {
      const dir = folder ?? (await this.draftHome(tab.note.home))
      const { canWriteAt } = await import('../../sharing/src/api')
      if (!(unasked ? canWriteAt(dir) : await this.takesWritesAt(dir))) return null
      await this.nestFor(dir, [])
      const claim = (path: string, run: () => Promise<NoteDoc | null>) => this.opened.opening(path, run)
      const saved =
        tab.kind === 'web'
          ? await import('./placing').then((one) => one.keepWeb(this, claim, tab, dir, file))
          : tab.kind === 'terminal'
            ? await import('./placing').then((one) => one.keepTerm(this, claim, tab, dir, file))
            : await this.saving.place(tab.note, dir, file ?? draftFile(tab.note))
      if (saved !== null && tab.behind !== null) {
        this.protection.copied(tab.behind, saved, this.rootHolding(tab.behind), this.rootHolding(saved))
      }
      this.persist()
      return saved
    } catch (error) {
      log('error', `save: ${tab.path ?? 'a draft'} - ${String(error)}`)
      if (!unasked) busy.failed(error instanceof Error ? error.message : String(error))
      return null
    } finally {
      this.keeping.delete(tab.id)
    }
  }
  async openPages(asked: string, page: number | null = null, how: OpenHow = {}) {
    const path = this.spelled(asked)
    await this.holdPaperBeside(path)
    const tab = this.showTab(await this.opened.opening(path, () => this.openDeck(path, page, how)), how)
    if (tab && page !== null && tab.page !== page) this.gotoPage = { path, page }
  }
  private async holdPaperBeside(path: string) {
    const pdf = path.replace(/\.pages$/i, '.pdf')
    if (this.opened.at(path) || !this.files.some((one) => samePath(one.path, pdf))) return
    if (!(await this.mayTurn(path))) return
    await this.turning(path)
      .then(({ pdf, root, move }) => pdf.adoptBeside(path, root, move))
      .then((adopted) => adopted && this.lockedLikeItsPaper(path, `${path}.pdf`))
      .catch((error: unknown) => {
        log('warn', `notebook beside its PDF: ${path} - ${String(error)}`)
      })
  }
  private async openDeck(path: string, page: number | null, how: OpenHow): Promise<NoteDoc | null> {
    const text = await readText(path)
    if (text === null) return unread(path).then(() => null)
    const { parseAhead } = await import('@orden/markdown/canvas')
    if (!parseAhead(text)) return unread(path).then(() => null)
    const file = this.document({ kind: 'pages', path, name: nameOf(path), text, dirty: false })
    const tab = new Tab(file, this.panes.focusedId)
    if (page !== null) tab.page = page
    this.arrive(tab, how)
    links.canvasRead(path, text)
    this.remember(path)
    this.persist()
    return file
  }
  async createPages(folder?: string, named?: string) {
    const dir = folder ?? this.activeSpace?.root
    if (!dir || !(await this.takesWritesAt(dir))) return
    if (named === undefined && this.startNaming('pages', dir)) return
    const { blankPages } = await import('@orden/markdown/pages')
    const { modes } = await import('../../modes/src/api')
    const name = await this.freeNameOnDisk(dir, named ?? PLACEHOLDER.pages)
    await this.made(dir, 'pages', name, blankPages(modes.pagesPaper))
  }
  private async made(dir: string, kind: 'note' | 'canvas' | 'pages', name: string, text: string, titling = false) {
    const path = await asked(() => writeNewNote(joinPath(dir, name), text))
    if (path === null) return
    this.showEntry(this.freshEntry(path, false))
    if (!samePath(dir, this.activeSpace?.root)) this.device.expand(dir)
    const fresh = new Tab(this.document({ kind, path, name: nameOf(path), text, dirty: false }), this.panes.focusedId)
    const tab = this.add(fresh)
    this.showNote()
    this.remember(path)
    this.dropScaffolding(tab)
    if (titling) this.titling = path
    this.undone.record({ kind: 'create', path })
    await this.loadTree()
    this.persist()
  }
  gotoPage = $state.raw<{ path: string; page: number } | null>(null)
  titling = $state<string | null>(null)
  async leaveTheWelcomeNote(): Promise<void> {
    const only = this.tabs.length === 1 ? this.tabs[0] : null
    if (!only || !samePath(only.path, WELCOME_PATH) || only.dirty) return
    const mine = this.notes.filter((one) => !samePath(one.path, WELCOME_PATH))
    const back = this.recent.find((path) => mine.some((one) => samePath(one.path, path)))
    const next = back ?? mine[0]?.path
    if (!next) return
    await this.openEntry(next, { activate: true })
    this.close(only.id)
  }
  async openFirst(path: string) {
    await this.openEntry(path, { activate: false })
    const only = this.tabs.length === 1 ? this.tabs[0] : null
    if (only && samePath(only.path, path)) this.front(only.id)
  }
  front(id: string) {
    this.activeTabId = id
    this.showNote()
    this.persist()
  }
  secondView(note: NoteDoc, how: OpenHow, essential: string | null = null): Tab {
    const tab = this.tabOn(note)
    tab.essential = essential
    this.add(tab, how.activate !== false, this.openedFrom(how, tab.paneId))
    if (how.activate !== false) this.showNote()
    this.persist()
    return tab
  }
  async openEntry(path: string, options: OpenHow = {}) {
    const guest = this.documents.some((one) => one.shared !== null && one.path === null)
    if (guest && (await (await import('./shared-twins')).boundAgain(this, path, options))) return
    const opener = openerFor(path, (one) => links.urlOf(one) !== null)
    switch (opener) {
      case null:
        return
      case 'pdf':
        await this.openPdf(path, null, options)
        return
      case 'web':
        await this.openWeb(path, options)
        return
      case 'html':
        if (isDesktop)
          this.openPage(fileAddress(await diskPathOf(path)), options.activate === false ? 'behind' : 'plain')
        return
      case 'pages':
        await this.openPages(path, null, options)
        return
      case 'canvas':
        await this.openCanvas(path, options)
        return
      case 'view': {
        if (!basesOn()) {
          busy.failed('Databases are off. Turn them on in Settings.')
          return
        }
        await (await tabKindLoaded('view')).open?.(path, options)
        return
      }
      case 'chat':
        await (await tabKindLoaded('chat')).open?.(path, options)
        return
      case 'term':
        await (await tabKindLoaded('terminal')).open?.(path, options)
        return
      case 'note':
        await this.open(path, options)
        return
    }
  }
  private dropScaffolding(kept: Tab) {
    for (const other of this.tabsIn(kept.paneId)) {
      if (other.id === kept.id || other.kind !== 'note' || other.path !== null || other.dirty || other.note.reads) {
        continue
      }
      this.close(other.id)
    }
  }
  async loadSpaces() {
    this.sharedSpaces.reread()
    await spaces.loadSpaces(this)
    mark('spaces listed')
  }
  async adoptSpace(name: string, fresh = false, home?: string): Promise<string> {
    return (await changes()).adoptSpace(this, name, fresh, home)
  }
  async addSpace(name: string) {
    return (await changes()).addSpace(this, name)
  }
  async renameSpace(id: string, name: string) {
    await (await changes()).renameSpace(this, id, name)
  }
  moveSpace(id: string, beforeId: string | null): boolean {
    return spaces.moveSpace(this, id, beforeId)
  }
  applySpaceOrder(roots: string[]): boolean {
    return spaces.applySpaceOrder(this, roots)
  }
  async selectSpace(id: string) {
    await spaces.selectSpace(this, id)
  }
  async showSpace(id: string) {
    await spaces.selectSpace(this, id)
  }
  async leaveArchived(): Promise<void> {
    const open = this.activeSpace
    if (!open || !this.archivedSpaces.has(open.root) || open.id === this.openedArchived) return
    const next = this.shownSpaces[0]
    if (next) await this.showSpace(next.id)
    else this.archivedSpaces.set(open.root, false)
  }
  async deleteSpace(id: string, keep = false, ended?: () => void) {
    return (await changes()).deleteSpace(this, id, keep, ended)
  }
  async dropSpace(id: string) {
    await (await changes()).dropSpace(this, id)
  }
  async loadTree() {
    const root = this.activeSpace?.root
    if (!root) return
    mark('tree asked')
    const space = this.activeSpaceId
    let tree: Entry | null
    try {
      tree =
        (await ahead.treeAhead(root, this.treeOptions)) ??
        (await invoke<Entry>('read_tree', { root, options: this.treeOptions }))
    } catch {
      tree = null
    }
    if (this.activeSpaceId !== space) return
    this.tree = tree
    unawaited(this.arrived())
    unawaited(this.settleOrder())
    acrossNow()?.listed()
    mark('tree read')
    unawaited(
      startup.turn('index').then(() =>
        askCase(
          root,
          this.files.map((one) => one.path),
        ),
      ),
    )
    this.picked.keepOnly((path) => !!this.entryAt(path))
    this.keepOpenRows(root)
    this.keepNaming()
    arriving.prune((path) => !!this.entryAt(path))
    if (!samePath(links.rootOf(), root)) {
      unawaited(links.build(root))
      unawaited(
        startup.turn('index').then(() =>
          Promise.all([import('./setext'), import('./titles-moved')]).then(async ([{ dropSetext }, { moveTitles }]) => {
            const signedIn = () => !!account.signIn
            await dropSetext(this, root, signedIn).catch((error: unknown) => {
              log('error', `setext headings in ${root} not rewritten - ${String(error)}`)
            })
            await moveTitles(this, root, signedIn).catch((error: unknown) => {
              log('error', `titles in ${root} not moved out of the text - ${String(error)}`)
            })
          }, unfetched),
        ),
      )
      unawaited(
        Promise.all([import('./own-keys-moved'), account.looked]).then(
          ([{ moveOwnKeysSoon }]) => moveOwnKeysSoon(root, this, !!account.signIn),
          unfetched,
        ),
      )
      if (protection.any) void account.looked.then(() => notesOnly(root), unfetched)
      unawaited(
        Promise.all([import('./pictures-owed'), account.looked]).then(([{ carryOwed }]) => carryOwed(), unfetched),
      )
      unawaited(
        Promise.all([import('./pictures-mended'), account.looked]).then(([{ mendPictures, mendWhenArrived }]) => {
          mendWhenArrived(this)
          return mendPictures(this, root).catch(unfetched)
        }, unfetched),
      )
      unawaited(services().warmSearch(root).catch(unfetched))
      unawaited(services().readPapers(root, this.files, this.tree).catch(unfetched))
    } else unawaited(links.seeVault(root))
  }
  async settleOrder(heard = false) {
    const root = this.activeSpace?.root
    const tree = this.tree
    if (root === undefined || !tree || !samePath(tree.path, root)) return
    const mode = this.sorting.formerOf(root)
    if (mode === 'manual' || mode === 'name') return
    if (!heard && account.signIn && syncStore()?.remoteIdFor(root)) return
    const { formerNames } = await formerOrder()
    if (this.tree !== tree) return
    const keep = (folder: Entry) => {
      const seen = formerNames(folder.children, mode)
      const drawn = shownNames(folder.children, this.arranged.listOf(folder.path))
      if (seen.some((name, at) => drawn[at] !== name)) this.arranged.set(folder.path, seen)
      for (const child of folder.children) if (child.is_dir) keep(child)
    }
    keep(tree)
    this.sorting.settle(root)
  }
  toggleHidden() {
    const shown = !this.treeOptions.showHidden
    this.keptTreeOptions.change(() => ({ showHidden: shown }))
    void this.loadTree()
  }
  move(from: string, intoFolder: string, how?: 'follows' | 'nests' | 'carries', asked = false): Promise<void> {
    return this.itsTurn(from, (at) => this.moving(at, intoFolder, how, asked))
  }
  private itsTurn(path: string, run: (at: string) => Promise<void>): Promise<void> {
    const id = rowIds.idOf(path)
    return this.undone.step(async () => {
      const at = rowIds.pathOf(id)
      if (at !== undefined) await run(at)
    })
  }
  private async moving(
    from: string,
    intoFolder: string,
    how: 'follows' | 'nests' | 'carries' | undefined,
    asked: boolean,
  ) {
    const name = nameOf(from)
    const target = joinPath(intoFolder, name)
    if (samePath(target, from) || within(from, intoFolder) !== null) return
    if (!(await this.takesWritesAt(from, intoFolder))) return
    if (!asked && (await mayLeaveShared([from], intoFolder)) === false) return
    const kind = await kindOnDisk(from)
    const leaving = spaceHolding(this.spaces, from)
    const away =
      leaving && within(leaving.root, intoFolder) === null
        ? await (await import('./leaving-space')).leavingSpace(this, from, intoFolder, target)
        : null
    this.showMove(from, target, kind)
    {
      await inFlight(target, () =>
        this.saving.holding(from, async () => {
          try {
            await this.renameOnDisk(from, target, kind)
          } catch (error) {
            this.showMove(target, from, kind, false)
            await away?.back()
            await this.loadTree()
            throw error
          }
          const rewrote = await this.retargetMoved(from, target)
          this.undone.record({
            kind: 'move',
            from,
            to: target,
            ...(rewrote ? { rewrote } : {}),
            ...(await away?.carry()),
            ...(how ? { [how]: true } : {}),
          })
          await this.fileMoved(from, target, kind)
        }),
      )
      await this.loadTree()
      await this.unnest(folderOf(from))
    }
    this.persist()
  }
  private async unnest(folder: string) {
    const entry = this.entryAt(folder)
    const back = entry && unnesting(entry)
    if (!back) return
    if (this.entryAt(joinPath(back.into, nameOf(back.note)))) return
    try {
      await this.undone.within(() => this.move(back.note, back.into, 'follows'))
      this.hideEntry(back.folder)
      await invoke('remove_empty_folder', { path: back.folder })
    } catch (error) {
      log('warn', `${back.note} stays in the folder of its name - ${String(error)}`)
    }
    await this.loadTree()
  }
  showNote() {
    if (!viewport.drawer) return
    if (this.rightShows !== null) this.closeRight()
    if (!this.panel) return
    this.panel = null
    this.persist()
  }
  async openRow(path: string, options: OpenHow = {}) {
    const entry = this.entryAt(path)
    if (!entry) return
    if (!entry.is_dir) return this.openEntry(path, options)
    const own = folderNote(entry)
    await this.open(own?.path ?? folderNotePath(path), { ...options, blank: !own })
  }
  async open(asked: string, options: OpenHow & { blank?: boolean; asNote?: boolean } = {}) {
    const path = this.spelled(asked)
    const inTab = this.tabs.some((one) => samePath(one.path, path))
    if (services().scratchpad.holds(path) && !options.asNote && options.activate !== false && !inTab) {
      await services().scratchpad.open()
      return
    }
    this.showTab(await this.opened.opening(path, () => this.openNote(path, options)), options)
  }
  private async openNote(path: string, options: OpenHow & { blank?: boolean }): Promise<NoteDoc | null> {
    const read = await look(path)
    const found = read.kind === 'text' ? read.text : null
    if (found === null && (arriving.coming.has(path) || keptAway.at(path))) {
      const waiting = this.document({
        kind: 'note',
        path,
        name: nameOf(path),
        text: '',
        dirty: false,
        waits: 'sync',
      })
      const tab = new Tab(waiting, this.panes.focusedId)
      this.arrive(tab, options)
      this.persist()
      return waiting
    }
    if (read.kind === 'unread') return import('./notices.svelte').then((one) => one.unread.say(path)).then(() => null)
    const doc = found ?? (options.blank ? '' : null)
    if (doc === null) return null
    const unwritten = found === null
    const previewing = options.preview ? this.replaceablePreview() : null
    const reusable = previewing?.kind === 'note' ? previewing : null
    if (reusable) {
      reusable.note.adopt({ path, name: nameOf(path), text: doc })
      if (unwritten) reusable.note.onDisk = null
      this.walked(reusable, path)
      this.placeAt(reusable, path)
      reusable.reading = false
      this.remember(path)
      this.persist()
      return reusable.note
    }
    const note = this.document({ kind: 'note', path, name: nameOf(path), text: doc, dirty: false })
    if (unwritten) note.onDisk = null
    const here = this.replacedHere(options)
    if (here?.kind === 'note') {
      this.flush()
      const was = here.note
      here.note = note
      this.walked(here, path)
      this.placeAt(here, path)
      here.reading = false
      this.saving.closed(was)
      this.remember(path)
      this.persist()
      return note
    }
    const tab = new Tab(note, this.panes.focusedId)
    this.walked(tab, path)
    this.placeAt(tab, path)
    this.arrive(tab, options)
    this.remember(path)
    this.persist()
    return note
  }
  private spelled(path: string): string {
    return this.entryAt(path)?.path ?? path
  }
  private placeAt(tab: Tab, path: string) {
    const place = this.positions.of(path)
    tab.cursor = place.cursor
    tab.scroll = place.scroll
    tab.anchor = place.anchor
    tab.folds = place.folds
  }
  openRelative(relative: string, how: OpenHow, from: string | null = null) {
    const root = this.rootHolding(from)
    if (!root) return
    void this.openEntry(insideSpace(root, relative), how)
  }
  activate(id: string) {
    this.activeTabId = id
    this.persist()
  }
  deselect(paneId: string = this.panes.focusedId) {
    this.panes.deselect(paneId)
  }
  deselectAll() {
    const panes = this.panes.all
    if (panes.some((one) => one.activeTabId !== null)) {
      for (const one of panes) this.panes.deselect(one.id)
      return
    }
    for (const one of panes) {
      const strip = this.tabsIn(one.id).map((tab) => tab.id)
      const back = this.panes.successorOf(strip)
      if (back) this.panes.activate(one.id, back)
    }
  }
  focusPane(id: string) {
    this.panes.focus(id)
  }
  showing(paneId: string): Tab | null {
    const id = this.panes.at(paneId)?.activeTabId
    return (id ? this.tabs.find((tab) => tab.id === id) : null) ?? null
  }
  private walked(tab: Tab, path: string) {
    tab.going = null
    if (samePath(tab.trail[tab.at], path)) return
    const behind = tab.trail.slice(0, tab.at + 1)
    tab.trail = [...behind, path].slice(-TRAIL)
    tab.at = tab.trail.length - 1
  }
  async walk(to: number, id: string | null = this.activeTabId) {
    const tab = this.tabs.find((one) => one.id === id)
    const path = tab?.trail[to]
    if (!tab || path === undefined) return
    const going = to === tab.at ? null : { to, path }
    tab.going = going
    if (!going) return
    this.flush()
    const note = await this.opened.opening(path, () => this.stepped(tab, path))
    if (tab.going !== going) return
    tab.going = null
    if (!note) return
    tab.note = note
    tab.at = to
    this.placeAt(tab, path)
    tab.reading = false
    this.activeTabId = tab.id
    this.showNote()
    this.remember(path)
    this.persist()
  }
  private async stepped(tab: Tab, path: string): Promise<NoteDoc | null> {
    const read = await this.lookAt(path, tab.note.seenIn)
    const awaited = samePath(tab.going?.path ?? null, path)
    if (read.kind === 'text') {
      const note = this.opened.make({ kind: 'note', path, name: nameOf(path), text: read.text, dirty: false })
      if (awaited) tab.note = note
      return note
    }
    if (!awaited) return null
    if (read.kind === 'unread') (await import('./notices.svelte')).unread.say(path)
    else {
      const behind = tab.trail.slice(0, tab.at).filter((one) => samePath(one, path)).length
      tab.trail = tab.trail.filter((one) => !samePath(one, path))
      tab.at = Math.max(Math.min(tab.at - behind, tab.trail.length - 1), 0)
    }
    return null
  }
  zoomPage(step: 'in' | 'out' | 'reset'): boolean {
    const tab = this.active
    if (tab?.kind !== 'web' || !webPages().of(tab.id).live) return false
    void services().sites.zoomStep(tab.id, step)
    return true
  }
  goBack(id: string | null = this.activeTabId, ask: TabAsk = 'plain') {
    this.goStep(-1, id, ask)
  }
  goForward(id: string | null = this.activeTabId, ask: TabAsk = 'plain') {
    this.goStep(1, id, ask)
  }
  private goStep(by: -1 | 1, id: string | null, ask: TabAsk) {
    const tab = this.tabs.find((one) => one.id === id)
    if (!tab) return
    if (ask !== 'plain') void this.stepAside(tab, by, ask)
    else if (tab.kind === 'web') void webPages().step(tab.id, by < 0 ? 'back' : 'forward')
    else if (tab.kind === 'explorer') void services().explorerStep(tab, by)
    else void this.walk((tab.going?.to ?? tab.at) + by, tab.id)
  }
  private async stepAside(tab: Tab, by: -1 | 1, ask: TabAsk) {
    if (tab.kind === 'web') {
      const url = await webPages().stepAddress(tab.id, by)
      if (url !== null) this.openPage(url, ask, tab.id)
      return
    }
    const path = tab.trail[tab.at + by]
    if (path !== undefined) await this.openEntry(path, howFor(ask))
  }
  keep(id: string) {
    if (this.previewTabId === id) this.previewTabId = null
  }
  async closeAsking(id: string) {
    const tab = this.tabs.find((one) => one.id === id)
    const ended = tab && (await this.mayClose([tab], () => void this.closeAsking(id)))
    if (!ended) return
    this.close(id)
    ended()
  }
  async closeActive() {
    const tab = this.active
    if (tab) await this.closeAsking(tab.id)
  }
  async closeAround(id: string, which: Around) {
    const tab = this.tabs.find((one) => one.id === id)
    const going = tab ? closedAround(this.tabsIn(tab.paneId), id, which) : []
    await this.closeMany(going.map((one) => one.id))
  }
  async closeMany(ids: readonly string[]) {
    const going = this.tabs.filter((one) => ids.includes(one.id))
    const ended = await this.mayClose(going, () => void this.closeMany(ids))
    if (!ended) return
    this.closeEach(
      going.map((one) => one.id),
      true,
      Date.now(),
    )
    ended()
  }
  async closeAllIn(paneId: string) {
    await this.closeMany(this.tabsIn(paneId).map((one) => one.id))
  }
  closesAllIn(paneId: string): number {
    return this.tabsIn(paneId).length
  }
  closesAround(id: string, which: Around): number {
    const tab = this.tabs.find((one) => one.id === id)
    return tab ? closedAround(this.tabsIn(tab.paneId), id, which).length : 0
  }
  private async mayClose(shown: readonly Tab[], again: () => void): Promise<(() => void) | null> {
    const closing = this.withTwins(shown)
    if (closing.some(unsaved)) {
      const { mayLose } = await import('./closing-unsaved')
      if (!(await mayLose(this, closing, again))) return null
    }
    if (!closing.some((tab) => tab.kind === 'terminal')) return () => undefined
    return services().mayEnd(closing, this.tabs)
  }
  async writeNow() {
    await this.saving.writeNow()
  }
  async writesSettled() {
    await this.saving.settled()
  }
  get writing(): boolean {
    return this.saving.writing
  }
  get saveTrouble(): string | null {
    return this.saving.trouble
  }
  close(id: string, reopenable = true, batch?: number) {
    this.closeEach([id], reopenable, batch)
  }
  closeEach(ids: readonly string[], reopenable = true, batch?: number): LeftTab[] {
    const open = this.tabs
    const left = ids.flatMap((id) => {
      const tab = this.tabs.find((one) => one.id === id)
      if (!tab) return []
      const front = this.showing(tab.paneId) === tab
      const closed = this.shut(tab, reopenable, batch)
      return closed ? [front ? { ...closed, instead: this.standsIn(tab.paneId) } : closed] : []
    })
    if (this.tabs !== open) this.persist()
    return left
  }
  private standsIn(paneId: string): string | null {
    const tab = this.showing(this.panes.at(paneId) ? paneId : this.panes.focusedId)
    return tab && (tab.path ?? tab.id)
  }
  private shut(tab: Tab, reopenable: boolean, batch?: number): ClosedTab | null {
    const { id, paneId } = tab
    const at = this.tabsIn(paneId).indexOf(tab)
    this.flush()
    const closed =
      reopenable && worthReopening(tab)
        ? { draft: this.draftOf(tab), paneId, at: Math.max(at, 0), ...(batch ? { batch } : {}) }
        : null
    if (closed) {
      this.closed.record(closed)
      const last = !this.tabs.some((one) => one !== tab && one.note === tab.note)
      if (last && isDraft(tab.note) && !this.opened.glancedAt(tab.note)) void this.trashWords(tab.note)
    }
    this.tabs = this.tabs.filter((one) => one.id !== id)
    this.dropTwin(id)
    if (this.previewTabId === id) this.previewTabId = null
    this.gone(tab)
    if (!this.panes.at(paneId)) return closed
    const left = this.tabsIn(paneId)
    const showing = this.panes.at(paneId)?.activeTabId === id ? null : this.showing(paneId)
    if (!paneStays(left.length, showing)) {
      if (this.closePaneOf(paneId)) this.panes.activate(paneId, null)
      return closed
    }
    if (this.panes.at(paneId)?.activeTabId === id) {
      this.panes.activate(
        paneId,
        this.panes.successorOf(
          left.map((one) => one.id),
          at,
        ),
      )
    }
    return closed
  }
  private closePaneOf(paneId: string): boolean {
    const held = this.heldIn(paneId)
    if (!this.panes.close(paneId)) return true
    for (const one of held) one.paneId = this.panes.focusedId
    return false
  }
  async reopenClosed() {
    for (let batch = this.closed.take(); batch.length; batch = this.closed.take()) {
      let back: Tab | null = null
      const after: Record<string, number> = {}
      for (const closed of batch) {
        const trashed = closed.trashed
        if (trashed !== undefined) {
          const { untrash } = await import('./placing')
          if (!(await untrash(trashed))) continue
        }
        const { reopening } = await import('./moving-space')
        const draft = await reopening(closed.draft)
        if (draft) back = (await this.tabBack({ ...closed, draft }, after)) ?? back
      }
      if (!back) continue
      this.panes.activate(back.paneId, back.id)
      this.panes.focus(back.paneId)
      this.persist()
      return
    }
  }
  async tabsBack(closed: readonly LeftTab[]) {
    const after: Record<string, number> = {}
    for (const one of [...closed].reverse()) {
      const tab = await this.tabBack(one, after)
      if (!tab) continue
      await (await sets()).fileAway([tab])
      if (one.instead !== undefined && one.instead === this.standsIn(tab.paneId))
        this.panes.activate(tab.paneId, tab.id)
    }
  }
  private async tabBack({ draft, paneId: from, at }: ClosedTab, after: Record<string, number>): Promise<Tab | null> {
    const stays = this.panes.at(from) !== null
    const paneId = stays ? from : this.panes.focusedId
    if (!stays) after[from] ??= this.tabsIn(paneId).length
    const [tab] = await this.tabsFrom([draft], paneId)
    if (!tab) return null
    const twice = (one: Tab) => one.note === tab.note && one.essential === tab.essential
    const there = this.otherOne(tab) ?? this.heldIn(tab.paneId).find(twice)
    if (there) return there
    this.tabs = this.placed(tab, tab.paneId, tab.paneId === paneId ? (after[from] ?? 0) + at : null)
    return tab
  }
  private async trashWords(note: NoteDoc) {
    const { trashWords } = await import('./placing')
    await trashWords(this, note).catch((error: unknown) => {
      log('warn', `a closed tab's words did not reach Recently deleted: ${String(error)}`)
    })
  }
  private placed(tab: Tab, paneId: string, at: number | null): Tab[] {
    const rest = this.tabs.filter((one) => one.id !== tab.id)
    const strip = rest.filter((one) => one.paneId === paneId && !one.essential)
    const after = at === null ? undefined : strip[Math.max(0, at)]
    const index = after ? rest.findIndex((one) => one.id === after.id) : -1
    if (index < 0) return [...rest, tab]
    return [...rest.slice(0, index), tab, ...rest.slice(index)]
  }
  flush() {
    this.saving.flush()
  }
  wordsNow() {
    this.saving.wordsNow()
  }
  replace(text: string, target?: Tab) {
    this.saving.replace(text, target)
  }
  async restoreVersion(text: string, target?: Tab) {
    const path = (target ?? this.active)?.path
    if (path && !(await this.takesWritesAt(path))) return
    this.saving.restoreVersion(text, target)
  }
  get worthKeeping(): { key: string; path: string; text: string; revision: number }[] {
    return this.saving.worthKeeping
  }
  get recent(): string[] {
    return this.device.recent.filter(
      (path) => !isChatTarget(path) && !this.outside(path) && !(this.archive.any && this.archive.has(path)),
    )
  }
  remember(path: string) {
    this.device.remember(path)
  }
  iconFor(spaceId: string | null): string | null {
    const space = this.spaces.find((entry) => entry.id === spaceId)
    return space ? this.device.iconOf(space.root) : null
  }
  tintFor(spaceId: string | null): string | null {
    const space = this.spaces.find((entry) => entry.id === spaceId)
    return space ? this.device.tintOf(space.root) : null
  }
  applyIcon(root: string, name: string | null, tint?: string | null): string | null {
    return this.device.applyIcon(root, name, tint)
  }
  setFolderIcon(path: string, value: string | null, tint: string | null = null) {
    this.folderIcons.set(path, value, value === null ? null : readTint(tint))
  }
  setIcon(spaceId: string, name: string | null, tint: string | null = null) {
    const space = this.spaces.find((entry) => entry.id === spaceId)
    if (!space) return
    const colour = name === null ? null : readTint(tint)
    this.device.setIcon(space.root, name, colour)
    void import('../../sync-store/src/api').then(({ sync }) => sync.pushIcon(space.root, name, colour))
  }
  get selection(): string[] {
    return this.picked.paths
  }
  isSelected(path: string): boolean {
    return this.picked.has(path)
  }
  select(path: string) {
    this.picked.select(path)
  }
  toggleSelect(path: string) {
    this.picked.toggle(path)
  }
  selectRange(path: string) {
    this.picked.range(path, this.visibleRows())
  }
  selectAll() {
    this.picked.all(this.visibleRows())
  }
  extendSelection(from: string, to: string) {
    this.picked.extend(from, to, this.visibleRows())
  }
  clearSelection() {
    this.picked.clear()
  }
  visibleTree(): TreeRow[] {
    return flatRows(this.shownTree, (path) => this.isExpanded(path)).map(({ entry }) => ({
      path: entry.path,
      folder: entry.is_dir,
      open: standsOpen(entry, (path) => this.isExpanded(path)),
    }))
  }
  visibleRows(): string[] {
    return this.visibleTree().map((row) => row.path)
  }
  dragPayload(path: string): string[] {
    return this.picked.dragging(path)
  }
  carriedNotes(transfer: DataTransfer | null): readonly string[] {
    const root = this.activeSpace?.root
    return root ? linkedFiles(this.tree, root, carriedRows(transfer)) : []
  }
  private asksFor(kind: Confirming, paths: readonly string[]): boolean {
    const files = (path: string) => Math.max(1, filesIn(this.entryAt(path)))
    return modes[kind] && outermost([...paths]).reduce((sum, path) => sum + files(path), 0) > 1
  }
  private async mayChange(verb: 'Copy' | 'Duplicate', paths: readonly string[], to?: string): Promise<boolean> {
    if (!this.asksFor('confirmCopy', paths)) return true
    return (await import('./asking')).mayChangePaths(verb, paths, to)
  }
  async moveMany(paths: string[], intoFolder: string, undoing = false, asked = undoing): Promise<boolean> {
    const { left, copied } = await this.moveLeaving(paths, intoFolder, undoing, asked)
    return !copied && !left.length
  }
  async moveLeaving(paths: string[], intoFolder: string, undoing = false, asked = undoing): Promise<Moved> {
    const ids = paths.map((path) => rowIds.idOf(path))
    const now = () => ids.flatMap((id) => rowIds.pathOf(id) ?? [])
    const going = paths.filter((path) => !samePath(folderOf(path), intoFolder))
    if (asked || !this.asksFor('confirmMove', going)) {
      return this.undone.step(() => this.movingMany(now(), intoFolder, undoing))
    }
    const may = await (await import('./asking')).mayMove(going, intoFolder)
    if (may === false) return { left: [...paths], copied: false }
    return this.undone.step(() => this.movingMany(now(), intoFolder, undoing, may !== null))
  }
  private async movingMany(paths: string[], intoFolder: string, undoing: boolean, asked = undoing): Promise<Moved> {
    const { canWriteAt } = await import('../../sharing/src/api')
    if (![intoFolder, ...paths].every((path) => canWriteAt(path))) {
      const copying =
        (await this.takesWritesAt(intoFolder)) &&
        !undoing &&
        (await this.asksOwnCopy(outermost(paths).map((one) => nameOf(one))))
      const left = copying ? await this.copyMany(paths, intoFolder, true) : [...paths]
      this.clearSelection()
      return { left, copied: copying }
    }
    if (!asked && (await mayLeaveShared(paths, intoFolder)) === false) {
      this.clearSelection()
      return { left: [...paths], copied: false }
    }
    const stuck = outermost(paths).filter(
      (path) => samePath(folderOf(path), intoFolder) || within(path, intoFolder) !== null,
    )
    const [first] = stuck
    if (first !== undefined) {
      const name = shownName(nameOf(first))
      const { gateNote } = await import('./notices.svelte')
      gateNote.show(within(first, intoFolder) !== null ? `${name} cannot go inside itself` : `${name} is already there`)
    }
    await this.nestFor(intoFolder, paths)
    const { each, tellLeft } = await import('./left')
    const { left } = await each(
      outermost(paths).filter((one) => !stuck.includes(one)),
      (path) => this.undone.within(() => this.move(path, intoFolder, undefined, true)),
    )
    this.clearSelection()
    const again = (some: string[]) => this.moveMany(some, intoFolder, undoing, true)
    const stayed = [...stuck, ...(await tellLeft(left, 'Not moved', again))]
    return { left: paths.filter((path) => stayed.some((one) => within(one, path) !== null)), copied: false }
  }
  private async nestFor(intoFolder: string, arriving: string[]) {
    const nesting = noteToNest(this.diskTree, intoFolder)
    if (!nesting || arriving.includes(nesting)) return
    this.showEntry(this.freshEntry(intoFolder, true))
    await this.undone.within(() => this.move(nesting, intoFolder, 'nests'))
    this.device.expand(intoFolder)
  }
  async copyMany(paths: string[], intoFolder: string, asked = false): Promise<string[]> {
    if (!(await this.takesWritesAt(intoFolder))) return paths
    if (!asked && !(await this.mayChange('Copy', paths, intoFolder))) return paths
    await this.nestFor(intoFolder, paths)
    const { landed, left } = await (await import('./copying')).copyRows(this, outermost(paths), () => intoFolder)
    await this.copied(landed, intoFolder)
    return (await import('./left')).tellLeft(left, 'Not done', (again) => this.copyMany(again, intoFolder, true))
  }
  async copyOwn(note: NoteDoc, intoFolder: string): Promise<void> {
    if (!(await this.takesWritesAt(intoFolder))) return
    const name = note.path === null ? fileNamed(note.name, note.kind) : nameOf(note.path)
    if (!(await this.asksOwnCopy([name]))) return
    if (note.path !== null) await this.savingSettled()
    const bytes =
      note.path === null
        ? new TextEncoder().encode(note.latest)
        : await invoke<ArrayBuffer>('read_file', { path: note.path }).catch(() => null)
    if (bytes !== null) await this.bringIn([new File([bytes], name)], intoFolder)
  }
  async asksOwnCopy(names: readonly string[]): Promise<boolean> {
    const [only] = names
    if (only === undefined) return false
    const { prompt } = await import('../../ui-kit/src/api')
    return prompt.confirm({
      title:
        names.length === 1
          ? `Make your own copy of ${shownName(only)}?`
          : `Make your own copies of ${names.length} items?`,
      detail: 'What is shared with you stays as it is.',
      confirmLabel: 'Make a copy',
    })
  }
  async duplicateMany(paths: string[], asked = false) {
    const writable = await this.takesWritesOf(paths)
    if (!asked && !(await this.mayChange('Duplicate', writable))) return
    const { landed, left } = await (await import('./copying')).copyRows(this, outermost(writable), folderOf)
    await this.copied(landed, null)
    await (await import('./left')).tellLeft(left, 'Not done', (again) => this.duplicateMany(again, true))
  }
  async bringIn(given: readonly PickedFile[], intoFolder: string, asked = false, whole = false): Promise<PickedFile[]> {
    if (!(await this.takesWritesAt(intoFolder))) return []
    const { bringIn, withoutHousekeeping } = await import('./copying')
    const files = whole ? given : withoutHousekeeping(given)
    if (!asked && files.length > 1 && modes.confirmCopy) {
      const { mayChange } = await import('./asking')
      const rows = files.map(({ name }) => ({ name, folder: false, files: 1 }))
      if (!(await mayChange('Copy', rows, { to: intoFolder }))) return []
    }
    await this.nestFor(intoFolder, [])
    const { landed, wrote, failed } = await bringIn(this, files, intoFolder)
    await this.copied(landed, intoFolder)
    if (failed !== null) {
      const { gateNote } = await import('./notices.svelte')
      gateNote.show(message(failed, 'Not everything could be brought in'))
    }
    return wrote
  }
  samePdfIn(from: string, root: string): Promise<string | null> {
    return invoke<string | null>('same_pdf', { from, space: root }).catch(() => null)
  }
  async draftPdf(from: string): Promise<void> {
    const open = await (await services().pdfPages()).draftPdf(this, from)
    if (open) this.showTab(open.note)
  }
  async keepPaper(note: NoteDoc, path: string): Promise<void> {
    await (await services().pdfPages()).keepPaper(this, note, path)
  }
  private async copied(landed: string[], into: string | null) {
    if (!landed.length) return
    if (into !== null && !samePath(into, this.activeSpace?.root)) this.device.expand(into)
    await this.loadTree()
    this.picked.all(landed)
    this.persist()
    const { sync } = await import('../../sync-store/src/api')
    sync.nudge()
  }
  async removeMany(paths: string[], asked = false): Promise<string[]> {
    const ids = paths.map((path) => rowIds.idOf(path))
    const going = this.deletable(paths)
    if (!asked && this.asksFor('confirmDelete', going)) {
      const { canWriteAt } = await import('../../sharing/src/api')
      const writable = going.filter((path) => canWriteAt(path))
      if (!(await (await import('./asking')).mayChangePaths('Delete', writable))) return paths
    }
    return this.undone.step(() => this.removingMany(ids))
  }
  private async removingMany(ids: string[]): Promise<string[]> {
    const { widened } = await import('./binning')
    const paths = ids.flatMap((id) => rowIds.pathOf(id) ?? [])
    const deletable = this.deletable(paths)
    if (deletable.length < outermost(paths).length) {
      const { gateNote } = await import('./notices.svelte')
      gateNote.show('Nothing archived is deleted')
    }
    const writable = (await this.takesWritesOf(deletable)).filter((path) => ids.includes(rowIds.idOf(path)))
    const refused = outermost(paths).filter((path) => !writable.includes(path))
    const going = widened(this, writable).map((path) => ({ path, id: rowIds.idOf(path) }))
    this.clearSelection()
    for (const { path } of going) this.hideEntry(path)
    await this.savedUnder(going.map(({ path }) => path))
    const { each, tellLeft } = await import('./left')
    const { left } = await each(going, async ({ path, id }) =>
      this.binned(path, id, (await kindOnDisk(path)) === 'folder'),
    )
    await this.loadTree()
    for (const folder of new Set(going.map(({ path }) => folderOf(path)))) await this.unnest(folder)
    await tellLeft(left, 'Not done', (again) => this.undone.step(() => this.removingMany(again.map(({ id }) => id))))
    return [...refused, ...left.map(({ path }) => path)]
  }
  async takesWritesAt(...paths: string[]): Promise<boolean> {
    return (await this.takesWritesOf(paths)).length === paths.length
  }
  private async takesWritesOf(paths: readonly string[]): Promise<string[]> {
    const { canWriteAt } = await import('../../sharing/src/api')
    const writable = paths.filter((path) => canWriteAt(path))
    if (writable.length < paths.length) {
      const { gateNote } = await import('./notices.svelte')
      gateNote.show(SHARED_TO_READ)
    }
    return writable
  }
  deletable(paths: readonly string[]): string[] {
    return outermost([...paths]).filter((path) => !this.keepsArchived(path))
  }
  keepsArchived(path: string): boolean {
    const root = this.spaces.find((one) => withinSpace(one.root, path) !== null)?.root
    return root !== undefined && this.archive.holdsIn(root, path)
  }
  entryAt(path: string): Entry | null {
    const found = entryAt(this.diskTree, path)
    return found && !samePath(found.path, this.diskTree?.path) ? found : null
  }
  showEntry(entry: Entry) {
    if (this.diskTree) this.diskTree = withEntry(this.diskTree, entry)
  }
  private hideEntry(path: string) {
    if (this.diskTree) this.diskTree = withoutEntry(this.diskTree, path)
  }
  private readonly shown = new Set<string>()
  private readonly rowStores = new Set<KeptByPath>([this.arranged, this.sorting, this.excluded, this.archive])
  private unshown(op: FileOp): boolean {
    return op.op !== 'moved' || !this.shown.has(`${op.from}\n${op.to}`)
  }
  private showMove(from: string, to: string, kind: 'file' | 'folder', told = true) {
    rowIds.moved(from, to)
    const op = { op: 'moved', from, to, kind, root: this.rootHolding(from), into: this.rootHolding(to) } as const
    this.device.follow(op)
    for (const store of this.rowStores) keeping(store)(op)
    if (told) this.shown.add(`${from}\n${to}`)
    else this.shown.delete(`${to}\n${from}`)
    if (this.diskTree) this.diskTree = withMove(this.diskTree, from, to)
  }
  heardMove(from: string, to: string, told = false) {
    const tree = this.diskTree
    const moved = entryAt(tree, from)
    if (!moved || !entryAt(tree, folderOf(to))?.is_dir) return
    this.showMove(from, to, moved.is_dir ? 'folder' : 'file', told)
  }
  heardGone(path: string) {
    const tree = this.diskTree
    if (tree && !samePath(tree.path, path) && entryAt(tree, path)) this.hideEntry(path)
  }
  freshEntry(path: string, isFolder: boolean): Entry {
    const at = Date.now()
    return { name: nameOf(path), path, is_dir: isFolder, modified: at, created: at, children: [] }
  }
  isExpanded(path: string): boolean {
    return this.device.isExpanded(path)
  }
  toggleFolder(path: string) {
    this.device.toggleFolder(path)
  }
  isTagOpen(path: string): boolean {
    return this.device.isTagOpen(path)
  }
  toggleTag(path: string) {
    this.device.toggleTag(path)
  }
  async openAtBlock(target: string, how: OpenHow = {}) {
    const root = this.activeSpace?.root
    if (!root) return
    const cut = target.indexOf('#')
    const relative = cut < 0 ? target : target.slice(0, cut)
    const said = cut < 0 ? '' : target.slice(cut + 1)
    const path = this.spelled(insideSpace(root, relative))
    await this.open(path, how)
    if (!said) return
    const doc = this.tabs.find((tab) => samePath(tab.path, path))?.doc ?? ''
    const line = lineOfTarget(doc, {
      path: relative,
      target: relative,
      heading: said.startsWith('^') ? null : said,
      block: said.startsWith('^') ? said.slice(1) : null,
      page: null,
    })
    if (line !== null) this.goto = { path, line }
  }
  revealFolder(path: string) {
    const root = this.activeSpace?.root
    if (root === undefined || within(root, path) === null) return
    let here = root
    for (const part of relativeTo(root, path).split('/')) {
      here = joinPath(here, part)
      this.device.expand(here)
    }
  }
  revealing = $state<string | null>(null)
  revealNote(path = this.active?.path) {
    if (path && isChatTarget(path)) {
      this.showPanel('chats')
      return
    }
    const root = this.activeSpace?.root
    if (!path || root === undefined || withinSpace(root, path) === null) return
    if (this.inEssentials(path)) {
      this.showPanel('tree')
      return
    }
    if (this.archive.has(path)) {
      this.showPanel('tree')
      services().showArchive(path)
      return
    }
    const holder = folderOf(folderOfNote(this.spaces, path) ?? path)
    if (!samePath(holder, root)) this.revealFolder(holder)
    this.showPanel('tree')
    this.revealing = path
  }
  private keepOpenRows(root: string) {
    const tree = this.tree
    if (!tree || !samePath(tree.path, root)) return
    const listed = arriving.coming.size ? withComing(tree, [...arriving.coming]) : tree
    this.device.keepOpen(root, (path) => {
      const entry = entryAt(listed, path)
      if (!entry) return path
      return standsOpen(entry, () => true) ? entry.path : null
    })
  }
  foldList() {
    const root = this.activeSpace?.root
    if (root !== undefined) this.device.foldUnder(root)
  }
  get unfolded(): boolean {
    return anyOpen(this.shownTree, (path) => this.isExpanded(path))
  }
  async openAtHeading(relative: string, heading: string, how: OpenHow = {}) {
    const root = this.activeSpace?.root
    if (!root) return
    const path = this.spelled(insideSpace(root, relative))
    await this.open(path, how)
    const doc = this.tabs.find((tab) => samePath(tab.path, path))?.doc ?? ''
    const line = lineOfHeading(scanHeadings(doc), heading)
    if (line !== null) this.goto = { path, line }
  }
  async retagNotes(from: string, to: string | null): Promise<number> {
    return text.retagNotes(this, from, to)
  }
  async noteText(path: string): Promise<string | null> {
    return text.noteText(this, path)
  }
  async toggleTaskAt(path: string, line: number, hash?: string): Promise<boolean> {
    return text.toggleTaskAt(this, path, line, hash)
  }
  async replaceInNotes(changes: Parameters<typeof text.replaceInNotes>[1], keeping?: text.Keeping): Promise<number> {
    return text.replaceInNotes(this, changes, keeping)
  }
  writeNoteText(path: string, before: string, after: string): Promise<boolean> {
    return text.writeNoteText(this, path, before, after)
  }
  async createNote(folder?: string, named?: string) {
    const dir = folder ?? this.activeSpace?.root
    if (!dir || !(await this.takesWritesAt(dir))) return
    if (named === undefined && this.startNaming('note', dir)) return
    const name = await this.freeNameOnDisk(dir, named ?? PLACEHOLDER.note)
    await this.made(dir, 'note', name, '', named === undefined)
  }
  async noteFrom(text: string, folder?: string): Promise<string | null> {
    const dir = folder ?? this.activeSpace?.root
    if (!dir) return null
    const stem = nameFromContent(text) ?? UNTITLED
    const name = await this.freeNameOnDisk(dir, `${stem}.md`)
    const path = await asked(() => writeNewNote(joinPath(dir, name), bodyFor(shownName(name), text)))
    if (path === null) return null
    this.showEntry(this.freshEntry(path, false))
    await this.loadTree()
    this.persist()
    return path
  }
  async createCanvas(folder?: string, named?: string) {
    const dir = folder ?? this.activeSpace?.root
    if (!dir || !(await this.takesWritesAt(dir))) return
    if (named === undefined && this.startNaming('canvas', dir)) return
    const { blankCanvas } = await import('@orden/markdown/canvas')
    const name = await this.freeNameOnDisk(dir, named ?? PLACEHOLDER.canvas)
    await this.made(dir, 'canvas', name, blankCanvas())
  }
  createInside(path: string, make = (folder: string): unknown => this.createNote(folder)): Promise<void> {
    return this.undone.step(async () => {
      const entry = this.entryAt(path)
      if (!entry || !(await this.takesWritesAt(path))) return
      const folder = entry.is_dir ? path : folderFor(path)
      if (samePath(folder, path) && !entry.is_dir) return
      if (!entry.is_dir) await this.undone.within(() => this.moveMany([], folder))
      await this.undone.within(() => Promise.resolve(make(folder)))
    })
  }
  freeName(dir: string, wanted: string, except?: string): string {
    return freePath(wanted, this.nameTaken(dir, except))
  }
  nameTaken(dir: string, except?: string): (name: string) => boolean {
    const taken = pathKeys(this.everyPath(), dir)
    if (except !== undefined) taken.delete(pathKey(except, dir))
    const has = (name: string) => taken.has(pathKey(joinPath(dir, name), dir))
    return (candidate) =>
      has(candidate) ||
      (/\.pages$/i.test(candidate) && has(`${candidate}.pdf`)) ||
      (/\.pages\.pdf$/i.test(candidate) && has(candidate.slice(0, -'.pdf'.length)))
  }
  async freeNameOnDisk(dir: string, wanted: string): Promise<string> {
    const { pairOf } = await import('@orden/markdown/pages')
    const found: string[] = []
    for (;;) {
      const listed = this.nameTaken(dir)
      const name = freePath(wanted, (candidate) => found.includes(candidate) || listed(candidate))
      const other = pairOf(name)
      const taken = (await onDisk(joinPath(dir, name))) || (other !== null && (await onDisk(joinPath(dir, other))))
      if (taken) found.push(name)
      else if (!this.nameTaken(dir)(name)) return name
    }
  }
  private everyPath(): Set<string> {
    const out = this.opened.paths
    const walk = (entry: Entry) => {
      for (const child of entry.children) {
        out.add(child.path)
        if (child.is_dir) walk(child)
      }
    }
    if (this.diskTree) walk(this.diskTree)
    return out
  }
  get naming(): Naming | null {
    return this.nowNaming
  }
  startRenaming(path: string, appending = false) {
    const inHeader = this.spaces.some((space) => samePath(space.root, path))
    const listed = this.openOn(this.sideOf('tree')) === 'tree'
    if (!(inHeader ? this.panel !== null : listed)) return
    this.leaveNaming()
    this.nowNaming = { path, appending, making: null, draft: null }
  }
  canRenameFromTab(tab: Tab): boolean {
    return tab.kind === 'terminal' || (tab.path !== null && this.entryAt(tab.path) !== null)
  }
  startNaming(kind: NewKind, dir: string): boolean {
    if (this.panel !== 'tree' || !this.tree) return false
    this.leaveNaming()
    const path = joinPath(dir, this.freeName(dir, PLACEHOLDER[kind]))
    this.showEntry(this.freshEntry(path, false))
    if (!samePath(dir, this.activeSpace?.root)) this.device.expand(dir)
    this.nowNaming = { path, appending: false, making: kind, draft: null }
    return true
  }
  async named(naming: Naming, name: string | null) {
    if (this.nowNaming !== naming) return
    this.nowNaming = null
    const { path, making } = naming
    if (making) this.hideEntry(path)
    if (name === null) return
    const dir = folderOf(path)
    const space = this.spaces.find((one) => samePath(one.root, path))
    if (making === 'canvas') await this.createCanvas(dir, name)
    else if (making === 'pages') await this.createPages(dir, name)
    else if (making === 'web') await this.createWebsite(dir, name)
    else if (making === 'database') await (await tabKindLoaded('view')).make?.(dir, name)
    else if (making) await this.createNote(dir, name)
    else if (space) await this.renameSpace(space.id, name)
    else await this.renameRow(path, name)
  }
  leaveNaming() {
    if (this.nowNaming) void this.named(this.nowNaming, this.nowNaming.draft)
  }
  private keepNaming() {
    const naming = this.nowNaming
    if (naming?.making) this.showEntry(this.freshEntry(naming.path, false))
    else if (naming && !entryAt(this.diskTree, naming.path)) this.leaveNaming()
  }
  namesBeside(path: string): string[] {
    const folder = entryAt(this.diskTree, folderOf(path))
    return (folder?.children ?? []).filter((one) => !samePath(one.path, path)).map((one) => one.name)
  }
  rename(path: string, name: string): Promise<void> {
    return this.itsTurn(path, async (at) => {
      const clean = name.trim()
      if (!clean || clean.includes('/') || clean.includes('\\')) return
      const target = joinPath(folderOf(at), clean)
      if (sameSpelling(target, at) || !(await this.takesWritesAt(at))) return
      await this.saving.holding(at, () => this.renameFile(at, target, true))
    })
  }
  holdingUnder(path: string, run: () => Promise<void>): Promise<void> {
    return this.saving.holding(path, run)
  }
  saveNow(note: OpenNote, path: string, first?: () => Promise<unknown>): Promise<Saved> {
    const open = this.documents.find((one) => one === note)
    if (!open) return Promise.resolve({ kind: 'gone', why: 'it is not open' })
    return this.saving.now(open, path, first)
  }
  holdingWrites<T>(path: string, run: () => Promise<T>, stalled: () => Promise<T>): Promise<T> {
    return this.saving.holding(path, run, stalled)
  }
  retitle(path: string, typed: string): Promise<string | null> {
    return import('./retitle').then((one) => one.retitle(this, path, typed))
  }
  renameRow(path: string, name: string): Promise<void> {
    const entry = this.entryAt(path)
    const file = (entry && namedNote(entry)?.path) ?? path
    return import('./retitle').then((one) => one.renameRow(this, file, name))
  }
  private async renameFile(path: string, target: string, undoable: boolean, hold = false) {
    await inFlight(target, () => this.renamingFile(path, target, undoable, hold))
  }
  private async renamingFile(path: string, target: string, undoable: boolean, hold: boolean) {
    const kind = await kindOnDisk(path)
    this.showMove(path, target, kind)
    try {
      await this.renameOnDisk(path, target, kind, hold ? { hold } : {})
    } catch (error) {
      this.showMove(target, path, kind, false)
      await this.loadTree()
      throw error
    }
    const rewrote = await this.retargetMoved(path, target)
    this.opened.at(path)?.flush()
    await this.fileMoved(path, target, kind)
    if (undoable) this.undone.record({ kind: 'rename', from: path, to: target, ...(rewrote ? { rewrote } : {}) })
    await this.loadTree()
    this.persist()
  }
  async renameOnDisk(from: string, to: string, kind: Kind, how: { hold?: boolean } = {}) {
    const op = {
      op: 'moved',
      from,
      to,
      kind,
      root: this.rootHolding(from),
      into: this.rootHolding(to),
    } as const
    await this.fileOps.doing(op, () => answered([from], () => invoke('rename_note', { from, to, ...how })))
  }
  private async retargetMoved(from: string, to: string): Promise<boolean> {
    try {
      return (await this.retarget(from, to, { moved: true })) > 0
    } catch (error) {
      log('error', `links to ${from} not rewritten after its move to ${to} - ${String(error)}`)
      return false
    }
  }
  async fileMoved(from: string, to: string, kind: Kind) {
    const root = kind === 'space' ? from : this.rootHolding(from)
    const into = kind === 'space' ? to : this.rootHolding(to)
    await this.fileOps.tell({ op: 'moved', from, to, kind, root, into })
  }
  async fileGone(path: string, kind: Kind, back?: string) {
    const root = this.rootHolding(path)
    await this.fileOps.tell({ op: 'removed', path, kind, root, ...(back ? { back } : {}) })
  }
  async fileCame(path: string, kind: 'file' | 'folder', key?: string, back?: string, putBack = !!back) {
    const root = this.rootHolding(path)
    await this.fileOps.tell({
      op: 'created',
      path,
      kind,
      root,
      ...(key ? { key } : {}),
      ...(back ? { back } : {}),
      ...(putBack ? { putBack } : {}),
    })
  }
  puttingBack(path: string, kind: 'file' | 'folder', run: () => Promise<void>): Promise<void> {
    return this.fileOps.doing({ op: 'created', path, kind, root: this.rootHolding(path) }, run)
  }
  rootHolding(path: string | null): string | null {
    if (path === null) return this.activeSpace?.root ?? null
    const holding = spaceHolding(this.spaces, path)
    return holding?.root ?? this.activeSpace?.root ?? null
  }
  remove(asked: string, folder: boolean): Promise<void> {
    const id = rowIds.idOf(asked)
    return this.undone.step(() => this.removing(id, folder))
  }
  private async removing(id: string, folder: boolean) {
    const { widened } = await import('./binning')
    const asked = rowIds.pathOf(id)
    if (asked === undefined || this.keepsArchived(asked) || !(await this.takesWritesAt(asked))) return
    rowIds.sameAt(asked, id)
    const [path = asked] = widened(this, [asked])
    const going = rowIds.idOf(path)
    this.hideEntry(path)
    await this.savedUnder([path])
    await this.binned(path, going, folder || path !== asked)
    await this.loadTree()
    await this.unnest(folderOf(path))
  }
  private async binned(path: string, id: string, isFolder: boolean) {
    const ended = await chatsEnding([path])
    const gone = async () => {
      const kept = await this.bin(path, isFolder, { settled: true, id })
      unawaited(ended())
      const open = this.tabs.filter((tab) => tab.path !== null && within(path, tab.path) !== null)
      const tabs = this.closeEach(open.map((tab) => tab.id))
      if (kept) this.undone.record({ kind: 'delete', path, ...kept, ...(tabs.length ? { tabs } : {}) })
      await this.fileGone(path, isFolder ? 'folder' : 'file', kept?.trashId ?? kept?.back)
    }
    await this.saving.holding(path, gone, gone)
  }
  async savingSettled() {
    this.saving.wordsNow()
    await inTime(this.saving.settled(), GIVE_UP)
  }
  async savedUnder(paths: readonly string[]) {
    this.saving.wordsNow()
    await inTime(this.saving.settledUnder(paths), GIVE_UP)
  }
  bin(path: string, isFolder: boolean, how: Binning = {}): Promise<Kept | null> {
    return import('./binning').then((one) => one.bin(this, path, isFolder, how))
  }
  undoFileAction(only?: FileAction): Promise<void> {
    const last = this.undone.last
    if (this.undone.idle && (!only || only === last)) this.foresee(last)
    return this.undone.turn(async () => (await import('./undoing')).undoLastFileAction(this, only))
  }
  takeBack(action: Extract<FileAction, { kind: 'import' }>): Promise<void> {
    return this.undone.turn(async () => (await import('./undoing')).takeBack(this, action))
  }
  private foresee(action: FileAction | undefined) {
    const tree = this.diskTree
    if (!action || !tree) return
    if (action.kind === 'many') {
      for (const step of [...action.steps].reverse()) this.foresee(step)
    } else if (action.kind === 'delete') {
      if (!entryAt(tree, action.path) && entryAt(tree, folderOf(action.path))?.is_dir) {
        this.showEntry(this.freshEntry(action.path, action.folder === true))
      }
    } else if (action.kind === 'create') {
      this.hideEntry(action.path)
    } else if (action.kind === 'move' || action.kind === 'rename') {
      if (entryAt(tree, action.to) && !entryAt(tree, action.from)) this.tree = withMove(tree, action.to, action.from)
    }
  }
  redoFileAction(only?: FileAction): Promise<void> {
    return this.undone.turn(async () => (await import('./redoing')).redoLastFileAction(this, only))
  }
  async arrived(only?: string) {
    for (const note of this.waiting) {
      const { path, wants: kind, name } = note
      if (path === null || (only !== undefined && !samePath(path, only))) continue
      await oneWriteAt(path, async (turn) => {
        const read = await this.readAs(kind, path, note.seenIn)
        await turn.write(() => {
          if (read.kind === 'text') this.opened.make({ kind, path, name, text: read.text, dirty: false })
          else if (read.kind === 'gone' && note.waits === 'folder') this.fileWentFrom(note)
        })
      }).catch((error: unknown) => log('error', `arrived: ${path} - ${String(error)}`))
    }
  }
  async lookAgain() {
    if (!this.waiting.some((note) => note.waits === 'folder')) return
    await this.loadSpaces()
    await this.loadTree()
  }
  async retarget(from: string, to: string, how: Retargeting = {}): Promise<number> {
    const root = this.rootHolding(from)
    if (!root) return 0
    const touched = await links.retarget(from, to, root, (path) => this.documentAt(path), how)
    this.flush()
    for (const note of this.documents) {
      if (!note.path || note.dirty) continue
      const path = note.path
      const holding = note.arrivals
      const revision = note.revision
      const fresh = await readText(path)
      if (fresh === null) continue
      if (!samePath(note.path, path) || note.arrivals !== holding || note.revision !== revision) {
        continue
      }
      if (fresh !== note.text) note.readFromDisk(fresh)
    }
    return touched
  }
  async keepFile(name: string, bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<void> {
    const dot = name.lastIndexOf('.')
    const { deliver } = await import('../../files-out/src/api')
    await deliver(
      dot > 0 ? name.slice(0, dot) : name,
      dot > 0 ? name.slice(dot + 1) : 'bin',
      'File',
      { bytes, mime },
      undefined,
    )
  }
  async followLink(jump: NoteJump, ask: LinkAsk = 'plain', from?: string | null) {
    const sharedFrom = from === undefined ? (this.active?.note.shared ?? null) : null
    if (sharedFrom !== null) {
      await sharedWithYou.follow(sharedFrom, jump.target, (name, bytes, mime) => this.keepFile(name, bytes, mime))
      return
    }
    const source = from === undefined ? (this.active?.path ?? null) : from
    const root = this.rootHolding(source)
    if (!root) return
    if (ask === 'aside') {
      await this.followAside(jump, root, source)
      return
    }
    const how = howFor(ask)
    if (isPdfTarget(jump.target)) {
      if (jump.path) await this.openPdf(insideSpace(root, jump.path), jump.page, how)
      return
    }
    if (isPagesTarget(jump.target)) {
      if (jump.path) await this.openPages(insideSpace(root, jump.path), jump.page, how)
      return
    }
    if (isCanvasTarget(jump.target)) {
      if (jump.path) await this.openCanvas(insideSpace(root, jump.path), how)
      return
    }
    if (jump.path && this.opensInNoTab(jump.path)) {
      await this.revealLinked(insideSpace(root, jump.path))
      return
    }
    if (jump.path && this.opensOwnKind(jump.path)) {
      await this.openEntry(insideSpace(root, jump.path), how)
      return
    }
    const path = jump.path ? insideSpace(root, jump.path) : await this.linkedOrMade(jump, root, source)
    if (!path) return
    if (isWebTarget(path) || links.urlOf(path) !== null) {
      await this.openWeb(path, how)
      return
    }
    await this.open(path, how)
    this.landOn(path, jump)
  }
  private opensOwnKind(path: string): boolean {
    const isUrlNote = (one: string) => links.urlOf(one) !== null
    const opener = openerFor(path, isUrlNote)
    return opener === 'view' || opener === 'chat' || opener === 'term'
  }
  private opensInNoTab(path: string): boolean {
    if (isMarkdownPath(path) || PLAIN_TEXT.test(path)) return false
    const isUrlNote = (one: string) => links.urlOf(one) !== null
    return openerFor(path, isUrlNote) === 'note'
  }
  private async revealLinked(path: string) {
    await (await import('../../files-out/src/api')).reveal(path)
  }
  private async followAside(jump: NoteJump, root: string, source: string | null) {
    if (jump.path && this.opensInNoTab(jump.path)) {
      await this.revealLinked(insideSpace(root, jump.path))
      return
    }
    if (jump.path && this.opensOwnKind(jump.path)) {
      await this.openEntry(insideSpace(root, jump.path), { beside: true })
      return
    }
    const path = jump.path
      ? insideSpace(root, jump.path)
      : isTabFile(jump.target)
        ? null
        : await this.linkedOrMade(jump, root, source)
    if (!path) return
    await this.openAside(path)
    this.landOn(path, jump)
  }
  private landOn(asked: string, jump: NoteJump) {
    if (jump.heading === null && jump.block === null) return
    const path = this.spelled(asked)
    const doc = this.tabs.find((tab) => samePath(tab.path, path))?.doc ?? ''
    const line = lineOfTarget(doc, jump)
    if (line !== null) this.goto = { path, line }
  }
  goto = $state.raw<{ path: string; line: number } | null>(null)
  private async linkedOrMade(jump: NoteJump, root: string, source: string | null): Promise<string | null> {
    const kind = jump.kind ?? 'wikilink'
    const known = await links.targetWhenRead(source, { kind, target: jump.target })
    return known === null ? this.makeLinked(jump.target, root, source, kind) : insideSpace(root, known)
  }
  private async makeLinked(
    target: string,
    root: string,
    source: string | null,
    kind: LinkKind = 'wikilink',
  ): Promise<string | null> {
    const slashed = target.replace(/[\\]/g, '/')
    if (slashed.trimStart().startsWith('//')) return null
    if (kind === 'markdown' && /(?:^|\/)\.{0,2}\s*$/.test(slashed)) return null
    const clean = slashed.replace(/^\/+|\/+$/g, '')
    if (!clean) return null
    const inside = source === null ? null : withinSpace(root, source)
    const here = inside === null || slashed.trimStart().startsWith('/') ? '' : folderOf(inside)
    const relative =
      kind === 'markdown' ? fromFolder(here, clean) : clean.includes('/') || !here ? clean : `${here}/${clean}`
    if (relative === null) return null
    const safe = insideOnly(isMarkdownPath(relative) ? relative : `${relative}.md`)
    if (safe === null) return null
    const path = insideSpace(root, safe)
    if (await onDisk(path)) return path
    if (!(await this.takesWritesAt(path))) return null
    if ((await asked(() => writeIfAbsent(path, ''))) === null) return null
    await this.loadTree()
    return path
  }
  async mergeInto(from: string, into: string) {
    await (await composing()).mergeInto(this, from, into)
  }
  private wholeNow(): Whole | null {
    this.flush()
    const tab = this.active
    return tab?.path ? { path: tab.path, doc: tab.doc } : null
  }
  async splitAtCaret(at: number) {
    const whole = this.wholeNow()
    if (whole) await (await composing()).splitAtCaret(this, whole, at)
  }
  async extractSelection(from: number, to: number) {
    const whole = this.wholeNow()
    if (whole) await (await composing()).extractSelection(this, whole, from, to)
  }
  async createUniqueNote(folder?: string) {
    const dir = folder ?? this.activeSpace?.root
    if (!dir || !(await this.takesWritesAt(dir))) return
    const name = await this.freeNameOnDisk(dir, `${noteId()}.md`)
    await this.made(dir, 'note', name, '', true)
  }
  get undoLabel(): string | null {
    return this.undone.label
  }
  get canRedo(): boolean {
    return this.undone.canRedo
  }
  async duplicate(path: string) {
    await this.duplicateMany([path])
  }
  private get sides(): Sides {
    return {
      panel: this.panel,
      rightPanel: this.rightPanel,
      right: this.rightHere,
      covered: services().scratchpad.on,
    }
  }
  private set sides(asked: Sides) {
    const next = viewport.touch ? panels.oneAtATime(this.sides, asked) : asked
    this.showLeft(next.panel)
    this.rightPanel = next.rightPanel
    if (!this.phone) this.right = next.right
    if (next.rightPanel) this.lastRight = next.rightPanel
    const pad = services().scratchpad
    if (pad.on && !next.covered) pad.hide()
    this.panelChosen = true
    this.persist()
  }
  private showLeft(panel: Panel | null) {
    this.panel = panel
    if (panel) this.lastLeft = panel
  }
  private get phone(): boolean {
    return viewport.device === 'phone'
  }
  private get rightHere(): Panel[] {
    return this.phone ? panels.phoneRight(this.right) : this.right
  }
  get reopens(): Panel {
    return this.phone && this.offers(this.lastLeft) ? this.lastLeft : 'tree'
  }
  sideOf(panel: Panel): PanelSide {
    return panels.sideOf(this.rightHere, panel)
  }
  openOn(side: PanelSide): Panel | null {
    const open = panels.openOn(this.sides, side)
    return open && this.offers(open) ? open : null
  }
  panelsOn(side: PanelSide, every: readonly Panel[]): Panel[] {
    return panels.panelsOn(this.rightHere, side, every).filter((one) => this.offers(one))
  }
  offers(panel: Panel): boolean {
    return panelHere(panel) && (panel !== 'ask' || (__AI__ && !viewport.touch))
  }
  get nextRight(): Panel | null {
    const last = this.lastRight
    const right = this.rightHere.filter((one) => this.offers(one))
    const open = this.rightPanel && this.offers(this.rightPanel) ? this.rightPanel : null
    return open ?? (last && right.includes(last) ? last : right[0]) ?? null
  }
  showPanel(next: Panel) {
    if (!this.offers(next)) return
    this.unfill()
    if (this.openOn(this.sideOf(next)) === next) return
    this.sides = panels.showing(this.sides, next)
  }
  private unfill(): boolean {
    if (this.panes.fills === null) return false
    this.panes.fills = null
    return true
  }
  closePanel(side: PanelSide = 'left') {
    if (!this.openOn(side)) return
    this.sides = panels.closing(this.sides, side)
  }
  movePanel(panel: Panel, side: PanelSide) {
    this.sides = panels.moving(this.sides, panel, side)
  }
  get rightShows(): Panel | 'scratchpad' | null {
    return services().scratchpad.on ? 'scratchpad' : this.openOn('right')
  }
  private padLast = false
  showRight(what: Panel | 'scratchpad', take = true) {
    if (what !== 'scratchpad') {
      this.showPanel(what)
      return
    }
    this.unfill()
    const pad = services().scratchpad
    if (!pad.on) pad.show(take)
  }
  closeRight() {
    const shows = this.rightShows
    if (shows === null) return
    this.padLast = shows === 'scratchpad'
    this.sides = { ...this.sides, rightPanel: null, covered: false }
  }
  toggleSidebar(side: PanelSide = 'left') {
    if (tabOverview.open) return
    if (side === 'right') {
      if (this.unfill() && this.rightShows !== null) return
      if (this.rightShows !== null) {
        this.closeRight()
        return
      }
      if (this.padLast) {
        this.showRight('scratchpad')
        return
      }
      const next = this.nextRight
      if (next) this.showPanel(next)
      return
    }
    if (this.unfill() && this.openOn(side)) return
    this.sides = { ...this.sides, panel: this.panel ? null : this.reopens }
  }
  split(along: Along, tabId?: string) {
    if (viewport.touch) return
    const tab = tabId ? this.tabs.find((one) => one.id === tabId) : this.active
    if (!tab) return
    const made = this.panes.split(along, tab.paneId)
    if (!made) return
    const beside = this.copyOf(tab, made.id)
    beside.cursor = tab.cursor
    beside.scroll = tab.scroll
    beside.anchor = tab.anchor
    beside.folds = tab.folds
    beside.source = tab.source
    this.add(beside)
    this.persist()
  }
  copyOf(tab: Tab, paneId: string): Tab {
    const copy = this.plainCopyOf(tab, paneId)
    copy.behind = tab.behind
    copy.camera = tab.camera
    copy.zoomChosen = tab.zoomChosen
    copy.cameraHeight = tab.cameraHeight
    return copy
  }
  private plainCopyOf(tab: Tab, paneId: string): Tab {
    const words = tab.kind === 'terminal' && tab.path === null ? shellWords(tab.doc) : null
    if (!words) return new Tab(tab.note, paneId)
    const note = this.document({
      kind: 'terminal',
      path: null,
      name: tab.note.name,
      text: JSON.stringify({ ...words, key: '', via: undefined }),
      dirty: false,
      home: tab.note.home,
    })
    return new Tab(note, paneId)
  }
  canDuplicateTab(tab: Tab): boolean {
    return !viewport.touch && tab.kind !== 'graph' && tab.kind !== 'chat' && !TAB_KINDS[tab.kind].single
  }
  canSplit(along: Along, tabId?: string): boolean {
    if (viewport.touch) return false
    const tab = tabId ? this.tabs.find((one) => one.id === tabId) : this.active
    return !!tab && this.panes.splittable(along, tab.paneId)
  }
  moveTab(id: string, paneId: string, at: number | null = null) {
    const tab = this.tabs.find((one) => one.id === id)
    if (!tab || !this.panes.at(paneId)) return
    const from = tab.paneId
    if (from === paneId && at === null) return
    const was = this.tabsIn(from).findIndex((one) => one.id === id)
    tab.paneId = paneId
    this.tabs = this.placed(tab, paneId, at)
    if (from !== paneId) {
      const left = this.tabsIn(from)
      if (!paneStays(left.length, this.showing(from))) this.closePaneOf(from)
      else if (this.panes.at(from)?.activeTabId === id) {
        this.panes.activate(
          from,
          this.panes.successorOf(
            left.map((one) => one.id),
            was,
          ),
        )
      }
    }
    this.activeTabId = id
    this.persist()
  }
  dropTab(id: string, landing: Landing) {
    if (!this.tabs.some((one) => one.id === id)) return
    if (landing.kind === 'strip') {
      const { paneId, before } = landing
      const strip = this.tabsIn(paneId).map((one) => one.id)
      const at = before === null ? -1 : (before === id ? strip : strip.filter((one) => one !== id)).indexOf(before)
      this.moveTab(id, paneId, at < 0 ? strip.length : at)
      return
    }
    if (landing.zone === 'middle') {
      this.moveTab(id, landing.paneId)
      return
    }
    const made = this.panes.split(alongOf(landing.zone), landing.paneId, madeFirst(landing.zone))
    if (made) this.moveTab(id, made.id)
  }
  canMoveToOtherPane(id: string): boolean {
    const tab = this.tabs.find((one) => one.id === id)
    if (!tab || viewport.touch) return false
    return this.panes.count > 1 || this.canLand('right', tab.paneId, id)
  }
  async dropNotes(paths: string[], landing: Landing) {
    if (!this.panes.at(landing.paneId)) return
    if (landing.kind === 'pane' && landing.zone !== 'middle') {
      await this.showBeside(paths, landing.paneId, landing.zone)
      return
    }
    this.panes.focus(landing.paneId)
    let where = landing
    for (const path of paths) {
      const tab = await this.tabOpenedOn(path)
      if (!tab) continue
      this.dropTab(tab.id, where)
      if (where.kind === 'pane' || where.before !== tab.id) continue
      const strip = this.tabsIn(where.paneId)
      where = { ...where, before: strip[strip.indexOf(tab) + 1]?.id ?? null }
    }
  }
  private async tabOpenedOn(path: string): Promise<Tab | null> {
    const before = this.active
    await this.openEntry(path)
    const tab = this.active
    return !tab || tab.kind === 'settings' || (tab === before && !samePath(tab.path, path)) ? null : tab
  }
  private openAt(path: string): Tab | null {
    return this.tabHere((one) => samePath(one.path, path))
  }
  private async showBeside(paths: readonly string[], paneId: string, side: Side) {
    const made = this.panes.split(alongOf(side), paneId, madeFirst(side))
    if (!made) return
    for (const path of paths) {
      const open = this.openAt(path)
      const tab = open && open.kind !== 'web' ? this.secondView(open.note, {}) : await this.tabOpenedOn(path)
      if (tab) this.moveTab(tab.id, made.id)
    }
    if (!this.panes.at(made.id) || this.heldIn(made.id).length) return
    this.closePaneOf(made.id)
    this.panes.focus(paneId)
  }
  async openAside(path: string) {
    const from = this.panes.focusedId
    if (this.openAt(path)?.kind === 'web' || !this.canLand('right', from, null)) await this.openEntry(path)
    else await this.showBeside([path], from, 'right')
  }
  canLand(side: Side, paneId: string, tabId: string | null): boolean {
    if (viewport.touch || !this.panes.splittable(alongOf(side), paneId)) return false
    const leaves = (one: Tab) =>
      tabId === null ? one.kind === 'web' && carried().some((path) => samePath(one.path, path)) : one.id === tabId
    return paneStays(this.tabsIn(paneId).filter((one) => !leaves(one)).length, this.showing(paneId))
  }
  async closePane(paneId: string = this.panes.focusedId) {
    if (this.panes.count < 2) return
    const tabs = this.heldIn(paneId)
    const ended = await this.mayClose(tabs, () => void this.closePane(paneId))
    if (!ended) return
    this.closeEach(
      tabs.map((tab) => tab.id),
      true,
      Date.now(),
    )
    ended()
  }
  twins(paneId: string): string[] {
    const note = this.showing(paneId)?.note
    if (!note) return []
    return this.panes.all.filter((one) => one.id !== paneId && this.showing(one.id)?.note === note).map((one) => one.id)
  }
  toggleLink(paneId: string) {
    const on = !(this.panes.at(paneId)?.linked ?? false)
    for (const id of [paneId, ...this.twins(paneId)]) this.panes.setLinked(id, on)
  }
  canStack(paneId: string = this.panes.focusedId): boolean {
    if (viewport.touch) return false
    return this.tabsIn(paneId).filter((tab) => tab.kind === 'note' && !tab.reading).length > 1
  }
  stacked(paneId: string = this.panes.focusedId): boolean {
    return this.panes.at(paneId)?.stacked ?? false
  }
  toggleStacked(paneId: string = this.panes.focusedId) {
    this.panes.setStacked(paneId, !this.stacked(paneId))
    this.persist()
  }
  collapsePanes() {
    if (this.panes.count < 2) return
    const kept = this.panes.focusedId
    for (const tab of this.tabs) if (this.panes.at(tab.paneId)) tab.paneId = kept
    this.panes.collapse()
    this.persist()
  }
  saveLayout(name: string) {
    this.layouts.save(name, this.layout())
  }
  async useLayout(name: string) {
    const layout = this.layouts.of(name)
    if (!layout) return
    const kept = panesOf(layout.frame).flatMap((pane) => pane.tabs.map((tab) => tab.path))
    const going = this.tabs.filter(
      (tab) =>
        this.panes.at(tab.paneId) &&
        !tab.dirty &&
        (tab.path === null || !kept.some((path) => samePath(path, tab.path))),
    )
    const ended = await this.mayClose(going, () => void this.useLayout(name))
    if (ended) await this.applyLayout(layout, true, ended)
  }
}
function shellWords(doc: string): object | null {
  try {
    const words: unknown = JSON.parse(doc)
    return typeof words === 'object' && words !== null && 'shell' in words ? words : null
  } catch {
    return null
  }
}
function firstOnes(tabs: (Tab | null)[], ones: Set<string>): (Tab | null)[] {
  return tabs.map((tab) => {
    if (!tab || !TAB_KINDS[tab.kind].single) return tab
    if (ones.has(tab.kind)) return null
    ones.add(tab.kind)
    return tab
  })
}
export const workspace = new Workspace()
account.forgetWithSession(() => unawaited(workspace.sharedFor()))
links.archivedIn = (root) => workspace.archive.keysOf(root)
links.spaceOf = (path) => workspace.rootHolding(path)
links.lockedAt = (path) => protection.locked(path)
links.locksSeen = () => protection.seen
providePort('workspace.view', {
  get spaces() {
    return workspace.spaces
  },
  get tabs() {
    return workspace.tabs
  },
  get tree() {
    return workspace.tree
  },
  get activeRoot() {
    return workspace.activeSpace?.root ?? null
  },
  showSpace: (id) => workspace.showSpace(id),
  renameSpace: (id, name) => workspace.renameSpace(id, name),
  openEntry: (path) => workspace.openEntry(path),
  openShared: (item, text) => workspace.openShared(item, text),
  showingShared: (id) => workspace.showingShared(id),
  closeShared: (id) => workspace.closeShared(id),
  follow: (follower) => workspace.fileOps.follow(follower),
})
providePort('workspace.notes', {
  get activeRoot() {
    return workspace.activeSpace?.root ?? null
  },
  documentAt: (path) => workspace.documentAt(path),
  leftOut: (root) => workspace.leftOutOf(root),
  openAt: async (path, line) => {
    await workspace.open(path)
    workspace.goto = { path, line }
  },
  toggleTaskAt: async (path, line, hash) => {
    await workspace.toggleTaskAt(path, line, hash)
  },
  settled: () => workspace.savingSettled(),
  changeText: (path, make, how) => changeText(workspace, path, make, how),
})

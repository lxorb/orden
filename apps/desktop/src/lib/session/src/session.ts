import type { FoldLines } from '@orden/editor'
import { isBaseTarget, isChatTarget, isPagesTarget, isPdfTarget, isWebTarget } from '@orden/markdown/links'
import {
  identifier,
  nameOf,
  samePath,
  isNumber,
  isRecord,
  isShare,
  isString,
  type RootId,
  type Share,
  stringList,
} from '../../platform/src/api'
import { roomKind } from '../../collab/src/api'
import type { WorkspaceSpace } from '@orden/contracts'
import { type Lent, type TabKind, type Unsent } from '../../documents/src/api'
import { type Along, type Frame, joined, pane } from '../../panes/src/api'
import { type Panel, PANELS, type Shown } from './panels'
import { builtinName, isTabKind, readViewSpec, TAB_KINDS } from '../../tab-kinds/src/api'

export interface Draft {
  kind: TabKind
  path: string | null
  name: string
  doc: string
  dirty: boolean
  cursor: number
  scroll: number
  anchor?: number | undefined
  folds?: readonly FoldLines[] | undefined
  base?: string | undefined
  next?: readonly string[] | undefined
  share?: Share | undefined
  lent?: Lent | undefined
  unsent?: Unsent | undefined
  reading?: boolean | undefined
  source?: boolean | undefined
  page?: number | undefined
  zoom?: number | undefined
  address?: string | undefined
  apart?: string | undefined
  behind?: string | undefined
  space?: string | undefined
  of?: string | undefined
  essential?: string | undefined
  seenIn?: RootId | undefined
}
export interface PaneDraft {
  id: string
  tabs: Draft[]
  active: number
  recent?: number[]
  linked: boolean
  stacked?: boolean
}
export type FrameDraft =
  | { kind: 'pane'; pane: PaneDraft }
  | { kind: 'split'; id: string; along: Along; fraction: number; sides: [FrameDraft, FrameDraft] }
export interface Layout {
  frame: FrameDraft
  focused: string
  panel: Panel | null
}
export interface Position {
  cursor: number
  scroll: number
  anchor?: number | undefined
  folds?: readonly FoldLines[] | undefined
  at: number
}
export interface ClosedTab {
  draft: Draft
  paneId: string
  at: number
  batch?: number
  shut?: boolean
  trashed?: string | undefined
}
export interface Session {
  spaces: WorkspaceSpace[]
  activeSpace: string | null
  positions?: Record<string, Position>
  layout?: Layout
  closed?: ClosedTab[]
  away?: ClosedTab[]
  panel: Panel | null
  right?: Panel[]
  rightPanel?: Panel | null
  lastRight?: Shown | null
  known?: Panel[]
  sets?: unknown
}
export function isPanel(value: unknown): value is Panel {
  return PANELS.some((panel) => panel === value)
}
function tabKind(value: unknown, path: unknown): TabKind {
  const said = isTabKind(value) ? value : 'note'
  if (typeof path !== 'string') return said
  if (isWebTarget(path)) return 'web'
  if (isBaseTarget(path)) return 'view'
  if (isChatTarget(path)) return 'channel'
  if (isPagesTarget(path)) return 'pages'
  if (isPdfTarget(path)) return 'pdf'
  if (roomKind(path) === 'plane') return 'canvas'
  return said === 'canvas' || said === 'pages' ? 'note' : said
}
function isSpace(value: unknown): value is WorkspaceSpace {
  return isRecord(value) && isString(value.id) && isString(value.name) && isString(value.root)
}
function readFolds(value: unknown): readonly FoldLines[] | null {
  if (!Array.isArray(value)) return null
  const out = value.filter(
    (one): one is FoldLines =>
      Array.isArray(one) && one.length === 2 && one.every(Number.isInteger) && one[0] >= 1 && one[1] > one[0],
  )
  return out.length ? out : null
}
function unsentIn(value: unknown): Unsent | undefined {
  if (!isRecord(value)) return undefined
  const { read, update, kept } = value
  if (isString(update) && isString(kept)) return { update, kept }
  return typeof read === 'string' ? { read } : undefined
}
const lentIn = (value: unknown): Lent | null =>
  isRecord(value) && isString(value.id) && isString(value.to) ? { id: value.id, to: value.to } : null
export function unlent({ lent: _lent, unsent: _unsent, ...draft }: Draft): Draft | null {
  return draft.dirty && draft.doc.trim() ? draft : null
}
export function readDraft(value: unknown): Draft | null {
  if (!isRecord(value)) return null
  const { kind, path, name, doc, dirty, cursor, scroll, anchor, share, reading } = value
  const { folds, page, zoom, address, space, source, apart, behind, base, next, shared } = value
  if (typeof name !== 'string' || typeof doc !== 'string') return null
  if (path !== null && typeof path !== 'string') return null
  if (path === null && dirty !== true && isString(kind) && !isTabKind(kind)) return null
  const lent = path === null ? lentIn(value.lent) : null
  const unsent = lent && dirty === true ? unsentIn(value.unsent) : undefined
  const shut = readFolds(folds)
  const going = stringList(next)
  const builtin = path === null && tabKind(kind, path) === 'view' ? readViewSpec(doc)?.builtin : undefined
  const read: Draft = {
    kind: tabKind(kind, path),
    path,
    name: builtin === undefined ? name : builtinName(builtin),
    doc,
    dirty: dirty === true,
    cursor: isNumber(cursor) ? cursor : 0,
    scroll: isNumber(scroll) ? scroll : 0,
    ...(isNumber(anchor) ? { anchor } : {}),
    ...(shut ? { folds: shut } : {}),
    ...(path !== null && dirty === true && typeof base === 'string' ? { base } : {}),
    ...(path !== null && dirty === true && going?.length ? { next: going } : {}),
    ...(isShare(share) ? { share } : {}),
    ...(reading === true ? { reading: true } : {}),
    ...(typeof source === 'boolean' ? { source } : {}),
    ...(isNumber(page) && page >= 1 ? { page } : {}),
    ...(isNumber(zoom) && zoom > 0 ? { zoom } : {}),
    ...(isString(address) ? { address } : {}),
    ...(path === null && isString(space) ? { space } : {}),
    ...(isString(value.of) ? { of: value.of } : {}),
    ...(lent ? { lent } : {}),
    ...(unsent ? { unsent } : {}),
    ...(path === null && isString(apart) ? { apart } : {}),
    ...(path === null && isString(behind) ? { behind } : {}),
    ...(isString(value.essential) ? { essential: value.essential } : {}),
    ...(path !== null && isString(value.seenIn) ? { seenIn: value.seenIn } : {}),
  }
  return path === null && isString(shared) && !lent ? unlent(read) : read
}
function readDrafts(value: unknown): Draft[] {
  if (!Array.isArray(value)) return []
  return value.map(readDraft).filter((draft): draft is Draft => draft !== null)
}
function readPane(value: unknown): PaneDraft | null {
  if (!isRecord(value) || !isString(value.id)) return null
  const found = Array.isArray(value.tabs) ? value.tabs.map(readDraft) : []
  const tabs = found.filter((draft): draft is Draft => draft !== null)
  const placeOf = (at: number) => tabs.findIndex((draft) => draft === found[at])
  return {
    id: value.id,
    tabs,
    active: isNumber(value.active) ? placeOf(value.active) : 0,
    ...(Array.isArray(value.recent)
      ? { recent: value.recent.filter(isNumber).flatMap((at) => (found[at] ? [placeOf(at)] : [])) }
      : {}),
    linked: value.linked === true,
    stacked: value.stacked === true,
  }
}
const ALONG: readonly Along[] = ['row', 'column']
function readFrame(value: unknown): FrameDraft | null {
  if (!isRecord(value)) return null
  if (value.kind === 'split') {
    const sides = Array.isArray(value.sides) ? value.sides.map(readFrame) : []
    const [first, second] = sides
    if (!first || !second) return first ?? second ?? null
    const along = ALONG.find((one) => one === value.along) ?? 'row'
    const fraction = isNumber(value.fraction) ? value.fraction : 0.5
    const id = isString(value.id) ? value.id : identifier()
    return { kind: 'split', id, along, fraction, sides: [first, second] }
  }
  const pane = readPane(value.pane)
  return pane ? { kind: 'pane', pane } : null
}
export function readLayout(value: unknown): Layout | null {
  if (!isRecord(value)) return null
  const frame = readFrame(value.frame)
  if (!frame) return null
  return {
    frame,
    focused: isString(value.focused) ? value.focused : '',
    panel: isPanel(value.panel) ? value.panel : null,
  }
}
export function readPosition(value: unknown): Position | null {
  if (!isRecord(value)) return null
  const { cursor, scroll, anchor, folds, at } = value
  if (!isNumber(cursor) || !isNumber(scroll)) return null
  const kept = readFolds(folds)
  return {
    cursor,
    scroll,
    at: isNumber(at) ? at : 0,
    ...(isNumber(anchor) ? { anchor } : {}),
    ...(kept ? { folds: kept } : {}),
  }
}
function readPositions(value: unknown): Record<string, Position> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([path, one]) => {
      const place = readPosition(one)
      return place ? [[path, place]] : []
    }),
  )
}
export const wordsOnly = ({ kind, path, doc, dirty }: Draft): boolean =>
  TAB_KINDS[kind].words && (dirty || (path === null && doc.trim() !== ''))
export const unwritten = ({ draft, trashed }: ClosedTab): boolean => trashed === undefined && wordsOnly(draft)
export function readClosed(value: unknown): ClosedTab | null {
  if (!isRecord(value)) return null
  const draft = readDraft(value.draft)
  if (!draft) return null
  return {
    draft,
    paneId: isString(value.paneId) ? value.paneId : '',
    at: isNumber(value.at) && value.at >= 0 ? value.at : 0,
    ...(isNumber(value.batch) ? { batch: value.batch } : {}),
    ...(value.shut === true ? { shut: true } : {}),
    ...(isString(value.trashed) ? { trashed: value.trashed } : {}),
  }
}
function readStrip(value: Record<string, unknown>, panel: Panel | null): Layout | null {
  const strip = Array.isArray(value.tabs) ? readDrafts(value.tabs) : []
  const paths = stringList(value.openPaths) ?? []
  const tabs = strip.length ? strip : readDrafts(paths.map((path) => ({ path, name: nameOf(path), doc: '' })))
  if (!tabs.length) return null
  const at = isString(value.activePath) ? value.activePath : null
  const front = isNumber(value.active) ? value.active : tabs.findIndex((tab) => samePath(tab.path, at))
  const id = identifier()
  return { frame: { kind: 'pane', pane: { id, tabs, active: Math.max(0, front), linked: false } }, focused: id, panel }
}
export function arrivingWith(read: Layout, now: Layout): Layout {
  const panes = panesOf(read.frame)
  const held = panes.flatMap((one) => one.tabs)
  const open = panesOf(now.frame)
    .flatMap((one) => one.tabs)
    .filter((tab) => tab.dirty || !held.some((one) => one.path && samePath(one.path, tab.path)))
  const into = (panes.find((one) => one.id === read.focused) ?? panes[0])?.id
  const frame = open.length
    ? eachPane(read.frame, (one) => (one.id === into ? { ...one, tabs: [...one.tabs, ...open] } : one))
    : read.frame
  return { ...read, panel: now.panel, frame }
}
export function readSession(value: unknown): Session | null {
  if (!isRecord(value)) return null
  const panel = isPanel(value.panel) ? value.panel : null
  const layout = readLayout(value.layout) ?? readStrip(value, panel)
  return {
    spaces: Array.isArray(value.spaces) ? value.spaces.filter(isSpace) : [],
    activeSpace: isString(value.activeSpace) ? value.activeSpace : null,
    panel: layout?.panel ?? panel,
    ...(Array.isArray(value.right) ? { right: [...new Set(value.right.filter(isPanel))] } : {}),
    ...(isPanel(value.rightPanel) ? { rightPanel: value.rightPanel } : {}),
    ...(isPanel(value.lastRight) || value.lastRight === 'scratchpad' ? { lastRight: value.lastRight } : {}),
    ...(Array.isArray(value.known) ? { known: value.known.filter(isPanel) } : {}),
    ...(value.sets === undefined ? {} : { sets: value.sets }),
    positions: readPositions(value.positions),
    ...(layout ? { layout } : {}),
    closed: allClosed(value.closed),
    away: allClosed(value.away),
  }
}
const allClosed = (value: unknown): ClosedTab[] =>
  Array.isArray(value) ? value.map(readClosed).filter((one): one is ClosedTab => one !== null) : []
export function panesOf(frame: FrameDraft): PaneDraft[] {
  if (frame.kind === 'pane') return [frame.pane]
  return [...panesOf(frame.sides[0]), ...panesOf(frame.sides[1])]
}
export function frameOf(draft: FrameDraft): Frame {
  if (draft.kind === 'pane') {
    const one = pane(draft.pane.id)
    one.linked = draft.pane.linked
    one.stacked = draft.pane.stacked === true
    return one
  }
  const share = Math.min(0.99, Math.max(0.01, draft.fraction))
  return joined(draft.id, draft.along, [
    { share, frame: frameOf(draft.sides[0]) },
    { share: 1 - share, frame: frameOf(draft.sides[1]) },
  ])
}
export function frameDraft(
  frame: Frame,
  strip: (pane: { id: string; activeTabId: string | null }) => {
    tabs: Draft[]
    active: number
    recent?: number[]
  },
): FrameDraft {
  if (frame.kind === 'pane') {
    const { tabs, active, recent } = strip(frame)
    return {
      kind: 'pane',
      pane: {
        id: frame.id,
        tabs,
        active,
        ...(recent?.length ? { recent } : {}),
        linked: frame.linked,
        stacked: frame.stacked,
      },
    }
  }
  const { id, along, parts } = frame
  return parts
    .map((one) => ({ share: one.share, draft: frameDraft(one.frame, strip) }))
    .reduceRight((rest, one, at) => {
      const share = one.share + rest.share
      const sides: [FrameDraft, FrameDraft] = [one.draft, rest.draft]
      return {
        share,
        draft: { kind: 'split', id: at ? `${id}-${at}` : id, along, fraction: one.share / share, sides },
      }
    }).draft
}
function eachPane(frame: FrameDraft, change: (pane: PaneDraft) => PaneDraft): FrameDraft {
  return frame.kind === 'split'
    ? { ...frame, sides: [eachPane(frame.sides[0], change), eachPane(frame.sides[1], change)] }
    : { kind: 'pane', pane: change(frame.pane) }
}
export function withNewPanes(layout: Layout, names: Record<string, string> = {}): Layout {
  const frame = eachPane(layout.frame, (one) => {
    const id = identifier()
    names[one.id] = id
    return { ...one, id }
  })
  return { ...layout, frame, focused: names[layout.focused] ?? '' }
}
const eachTab = (layout: Layout, change: (draft: Draft) => Draft): Layout => ({
  ...layout,
  frame: eachPane(layout.frame, (pane) => ({ ...pane, tabs: pane.tabs.map(change) })),
})
const unbased = ({ base: _base, unsent: _unsent, ...draft }: Draft): Draft => draft
export const withoutText = (layout: Layout): Layout =>
  eachTab(layout, (draft) =>
    draft.lent || (draft.path && draft.doc) ? { ...unbased(draft), doc: '', dirty: false } : draft,
  )

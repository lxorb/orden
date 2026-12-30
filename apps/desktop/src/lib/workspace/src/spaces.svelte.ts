import { tick } from 'svelte'
import { unawaited } from '@orden/contracts'
import { keptAhead, spacesAhead } from './ahead'
import { account } from '../../accounts/src/api'
import {
  IN_A_PAGE,
  identifier,
  samePath,
  invoke,
  isDesktop,
  isNative,
  isRecord,
  log,
  stored,
  without,
} from '../../platform/src/api'
import { firstScreen } from '../../first-screen/src/api'
import { type Desk, pane, paneIn, settledAll } from '../../panes/src/api'
import { arrivingWith, frameOf, type Layout, readLayout, withNewPanes } from '../../session/src/api'
import { homeOf, leftByAnother } from '../../left-spaces/src/api'
import { listedWith } from '../../web-backend/src/api'
import type { HoldsSpaces } from './space-changes'
import type { Space, workspace } from './workspace.svelte'
import type { Tab } from '../../documents/src/api'

type Workspace = typeof workspace

const at = (all: readonly Space[], root: string) => all.find((one) => samePath(one.root, root))
export function isAnothers(root: string): boolean {
  const who = account.accountId
  return !isNative && who !== null && leftByAnother(root, who)
}
export const isAside = ({ root, removed }: Space): boolean => removed !== undefined || isAnothers(root)
async function aheadAs(listed: readonly Space[]): Promise<{ name: string; path: string }[] | null> {
  const ahead = await spacesAhead()
  const found = ahead && (await listedWith(ahead, await keptAhead()).catch(() => null))
  return found?.length === listed.length && found.every(({ path }) => at(listed, path)) ? found : null
}
export async function loadSpaces(ws: HoldsSpaces) {
  let found: { name: string; path: string }[] | null = null
  let before = ws.spaces
  for (let round = 0; round < 3; round += 1) {
    before = ws.spaces
    found = (await aheadAs(before)) ?? (await invoke('list_spaces').catch(() => null))
    if (!found) return
    if (ws.spaces === before) break
  }
  if (!found) return
  if (stored('orden:spaces-deleted')) found = await (await import('./space-deleted')).undeleted(ws.spaces, found)
  const who = account.accountId
  let named = (entry: { name: string; path: string }) => entry.name
  if (!isNative && who !== null) {
    const all = found
    named = (entry) => {
      const home = homeOf(entry.path, who)
      const theirs = account.space(home)
      if (!theirs || theirs.name === entry.name) return entry.name
      const held = all.some((one) => sameName(one.name, theirs.name) && isAnothers(one.path))
      return held ? theirs.name : entry.name
    }
    found = found.filter((one) => !isAnothers(one.path))
  }
  const listed = found.map((entry) => ({
    id: ws.formerId(entry.path) ?? identifier(),
    name: named(entry),
    root: entry.path,
  }))
  ws.changeSpaces((all) => {
    const kept = all.filter(({ root }) => isDesktop || (at(listed, root) ?? !at(before, root)))
    const made = listed.filter(({ root }) => !at(all, root) && !at(before, root))
    return [
      ...kept.map((space) => {
        const name = (isDesktop ? undefined : at(listed, space.root)?.name) ?? space.name
        return name === space.name ? space : { ...space, name }
      }),
      ...made,
    ]
  })
  await showHeld(ws)
}
export async function showHeld(ws: HoldsSpaces) {
  const gone = ws.activeSpaceId
  const open = ws.spaces.find((space) => space.id === gone)
  if (open) {
    if (ws.tree && !samePath(ws.tree.path, open.root)) await ws.loadTree()
    return
  }
  const next = firstShown(ws)
  ws.sets.follows(next ?? GLOBAL)
  const kept = ws.sets.drafted[gone ?? GLOBAL]
  ws.activeSpaceId = next
  if (gone === null || next === null) return
  await ws.loadTree()
  if (!kept) await (await import('./sets.svelte')).sets.gone(gone)
}
export const sameName = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase()
export const firstShown = (ws: HoldsSpaces): string | null =>
  (ws.spaces.find((one) => !ws.archivedSpaces.has(one.root)) ?? ws.spaces[0])?.id ?? null
export const ownFirst = <One extends { root: string }>(
  list: readonly One[],
  shared: (root: string) => boolean,
): One[] => [...list.filter((one) => !shared(one.root)), ...list.filter((one) => shared(one.root))]
export const GLOBAL = 'global'
interface Aside extends Desk {
  fills?: string | null
  preview?: string | null
  held?: string | null
  inPage?: boolean
}
export const standing = (layout?: Layout): Desk =>
  layout ? { frame: frameOf(layout.frame), focusedId: layout.focused } : { frame: pane(identifier()), focusedId: '' }
export interface SetsDraft {
  on: string
  aside: Record<string, { layout: Layout }>
}
export class SpaceSets {
  private aside = $state.raw<Record<string, Aside>>({})
  drafted = $state.raw<Record<string, Layout>>({})
  private under: Readonly<Record<string, Promise<void>>> = {}
  takes: () => void = () => undefined
  constructor(private readonly ws: Workspace) {}
  get on(): string {
    return this.ws.activeSpaceId ?? GLOBAL
  }
  get coming(): Layout | undefined {
    return this.drafted[this.on]
  }
  get landing(): boolean {
    return Object.keys(this.drafted).length > 0
  }
  get aways(): string[] {
    return Object.keys(this.aside)
  }
  read(on: Layout | undefined, value: unknown): Record<string, string> {
    const names: Record<string, string> = {}
    const kept = isRecord(value) ? value : {}
    const sets = isRecord(kept.aside) ? kept.aside : {}
    const shown = typeof kept.on === 'string' && this.on in sets ? kept.on : this.on
    for (const [key, one] of Object.entries({ ...sets, ...(on && { [shown]: { layout: on } }) })) {
      const layout = isRecord(one) && readLayout(one.layout)
      if (layout) this.drafted = { ...this.drafted, [key]: withNewPanes(layout, names) }
    }
    if (this.coming) this.sit(standing(this.coming), this.tabsOf(this.on), this.ws.active)
    return names
  }
  sit({ frame, focusedId }: Desk, open: readonly Tab[], front: Tab | null, fills: string | null = null) {
    const { ws } = this
    ws.panes.restore(frame, focusedId, fills)
    this.carry(open, ws.panes.focusedId)
    if (front) ws.panes.show(ws.panes.focusedId, front.id)
    ws.onePane()
  }
  written(): SetsDraft | undefined {
    const { ws, on } = this
    const aside: SetsDraft['aside'] = {}
    for (const key of Object.keys({ ...this.drafted, ...this.aside })) {
      const set = this.aside[key]
      const now = set && this.tabsOf(key).length ? ws.layout(set.frame, set.focusedId) : null
      const draft = this.drafted[key]
      const layout = draft && now ? arrivingWith(draft, now) : (draft ?? now)
      if (key !== on && layout) aside[key] = { layout }
    }
    return Object.keys(aside).length ? { on, aside } : undefined
  }
  follows(to: string) {
    const { coming, on } = this
    if (coming && !this.drafted[to]) this.drafted = { ...without(this.drafted, on), [to]: coming }
  }
  turn(left: string | null) {
    const { ws, on } = this
    const coming = this.aside[on]
    if (on === GLOBAL || (left === null && !coming && !this.coming)) return
    firstScreen.leave()
    const { frame, focusedId, fills } = ws.panes
    const desk = coming ? this.tidy(on, coming) : standing(this.coming)
    const stays = left === null || paneIn(desk.frame, focusedId) !== null
    const [open, front] = stays ? [this.tabsOf(on), ws.active] : [[], null]
    this.aside = without(this.aside, on)
    if (!stays)
      this.putBy(left, {
        ...{ frame, focusedId, fills, preview: ws.previewTabId, held: ws.heldTabId },
        inPage: typeof document !== 'undefined' && document.documentElement.hasAttribute(IN_A_PAGE),
      })
    ws.panes.swapped(() => this.sit(desk, open, front, coming?.fills))
    ws.previewTabId = coming?.preview ?? null
    ws.heldTabId = coming?.held ?? null
    unawaited(this.settle(left, coming?.inPage))
  }
  land(key = this.on): Promise<void> {
    const under = this.under[key]
    if (under) return under
    const draft = this.drafted[key]
    if (!draft) return Promise.resolve()
    const { ws } = this
    const landing = ws.opened
      .arranging(async () => {
        const strips = await ws.built(draft)
        this.drafted = without(this.drafted, key)
        if (!this.deskOf(key)) this.putBy(key, standing(draft))
        ws.arrange(strips, key)
      })
      .finally(() => (this.under = without(this.under, key)))
    this.under = { ...this.under, [key]: landing }
    return landing
  }
  putBy(key: string, desk: Aside) {
    this.aside = { ...this.aside, [key]: desk }
  }
  forget(key: string) {
    this.aside = without(this.aside, key)
    this.drafted = without(this.drafted, key)
  }
  private async settle(left: string | null, inPage = false) {
    const { ws, on } = this
    await this.land().catch((error: unknown) => {
      log('warn', `sets: ${on} was not built - ${String(error)}`)
    })
    await tick()
    const front = ws.active?.kind
    if (on === this.on && (front === 'note' || (front === 'web' && inPage))) this.takes()
    if (!isDesktop || left === null) return
    const { hiddenTabs } = await import('./hidden-tabs.svelte')
    hiddenTabs.came(this.tabsOf(on))
    await hiddenTabs.left(this.tabsOf(left))
  }
  deskOf(key: string): Aside | undefined {
    return key === this.on ? this.ws.panes : this.aside[key]
  }
  tabsOf(key: string): Tab[] {
    const frame = this.deskOf(key)?.frame
    return frame ? this.ws.tabs.filter((tab) => paneIn(frame, tab.paneId)) : []
  }
  setOf(tab: Tab): string | null {
    return Object.entries(this.aside).find(([, { frame }]) => paneIn(frame, tab.paneId))?.[0] ?? null
  }
  private tidy(key: string, desk: Desk): Desk {
    if (this.drafted[key]) return desk
    return settledAll(desk, this.ws.tabs, (strip) => this.ws.panes.successorOf(strip))
  }
  tidied(key: string) {
    const was = this.deskOf(key)
    if (!was) return
    const { frame, focusedId } = this.tidy(key, was)
    if (key === this.on) this.ws.panes.restore(frame, focusedId)
    else this.putBy(key, { ...was, frame, focusedId })
  }
  reveal(tab: Tab) {
    const { ws } = this
    const key = this.setOf(tab)
    if (key !== null && ws.spaces.some((one) => one.id === key)) unawaited(ws.showSpace(key))
    if (!ws.panes.at(tab.paneId)) this.carry([tab], ws.panes.focusedId)
  }
  carry(tabs: readonly Tab[], paneId: string) {
    const { ws } = this
    if (!tabs.length) return
    for (const tab of tabs) tab.paneId = paneId
    ws.tabs = [...ws.tabs.filter((tab) => !tabs.includes(tab)), ...tabs]
  }
}

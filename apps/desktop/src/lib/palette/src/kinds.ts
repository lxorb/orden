import { foldName, isChatTarget } from '@orden/markdown/links'
import { headingWords } from '@orden/markdown/escapes'
import type { Command } from '../../commands/src/api'
import { fileMark } from '../../marks/src/api'
import { shownName, rowName, folderOf, insideSpace, relativeTo, withinSpace } from '../../platform/src/api'
import { frecency as visitWeight, shownAddress } from '@orden/scan/visits'
import type { Visit } from '@orden/scan/visits'
import type { Bookmark, PaletteHost, Entry } from '@orden/contracts'
import type { TabKind } from '../../documents/src/api'
import type { Candidate, Kind } from '../../matching/src/api'
import type { OpenTab, Row } from './rows'
import type { PaletteSetting } from '@orden/contracts'

export interface World {
  root: string
  files: readonly Entry[]
  tabs: readonly OpenTab[]
  active: string | null
  focused: TabKind | null
  recent: readonly string[]
  bookmarks: readonly Bookmark[]
  commands: readonly Command[]
  pages: readonly Visit[]
  settings: readonly PaletteSetting[]
  hosts: readonly PaletteHost[]
  worth: (key: string) => number
  now: number
  addressOf?: (path: string) => string | null
  elsewhere?: readonly { root: string; files: readonly Entry[] }[]
}
const LIFT = { bookmarked: 6, recent: 8, here: -24, unavailable: -30, about: 12, away: -1 }
const noteKey = (path: string) => `note:${path}`
const pageKey = (url: string) => `page:${url}`
function addressOf(url: string): string {
  try {
    return shownAddress(url)
  } catch {
    return url
  }
}
function tabKey(tab: OpenTab): string {
  return tab.path ? noteKey(tab.path) : tab.url ? pageKey(tab.url) : `tab:${tab.id}`
}
export function rowKey(row: Row): string | null {
  switch (row.kind) {
    case 'note':
      return noteKey(row.entry.path)
    case 'tab':
      return tabKey(row.tab)
    case 'command':
      return `command:${row.command.id}`
    case 'page':
      return pageKey(row.url)
    case 'setting':
      return `setting:${row.setting.section}/${row.setting.label}`
    case 'bookmark':
      return `bookmark:${row.mark.kind}:${row.mark.path}#${row.mark.text}`
    case 'host':
      return `host:${row.host.id}`
    case 'group':
      return `hosts:${row.group}`
    case 'place':
    case 'make':
    case 'address':
    case 'connect':
      return null
  }
}
export function litName(row: Row): string {
  if (row.kind === 'tab') return `tab:${row.tab.id}`
  if (row.kind === 'place') return `place:${row.line}:${row.text}`
  return `${row.kind} ${rowKey(row) ?? ''}`
}
interface Readings {
  names?: readonly string[]
  also?: readonly string[]
  lift?: number
  more?: number
}
function candidate(
  kind: Kind,
  name: string,
  item: Row,
  world: World,
  { names = [], also = [], lift = 0, more = 0 }: Readings = {},
): Candidate<Row> {
  const key = rowKey(item)
  const fold = (list: readonly string[]) => list.filter(Boolean).map(foldName)
  return {
    key,
    kind,
    name: foldName(name),
    names: fold(names),
    also: fold(also),
    lift,
    use: (key ? world.worth(key) : 0) + more,
    item,
  }
}
const hostOf = (address: string) => address.split('/')[0] ?? address
interface Reading {
  root: string
  key: string
  alike: string
  folder: string | null
  name: string
  also: string[]
}
const readings = new WeakMap<Entry, Reading>()
function readingOf(entry: Entry, root: string): Reading {
  const kept = readings.get(entry)
  if (kept?.root === root) return kept
  const shown = shownName(entry.name)
  const relative = relativeTo(root, entry.path)
  const reading: Reading = {
    root,
    key: noteKey(entry.path),
    alike: shown.toLowerCase(),
    folder: folderOf(relative) || null,
    name: foldName(shown),
    also: [shownName(relative)].filter(Boolean).map(foldName),
  }
  readings.set(entry, reading)
  return reading
}
function sharing(groups: readonly { root: string; files: readonly Entry[] }[]): (alike: string) => boolean {
  const named = new Map<string, number>()
  for (const { root, files } of groups) {
    for (const one of files) {
      const { alike } = readingOf(one, root)
      named.set(alike, (named.get(alike) ?? 0) + 1)
    }
  }
  return (alike) => (named.get(alike) ?? 0) > 1
}
function recentFirst(files: readonly Entry[], place: ReadonlyMap<string, number>): Entry[] {
  const lately: Entry[] = []
  const rest: Entry[] = []
  for (const entry of files) (place.has(entry.path) ? lately : rest).push(entry)
  lately.sort((a, b) => (place.get(a.path) ?? 0) - (place.get(b.path) ?? 0))
  return [...lately, ...rest]
}
export function candidates(world: World): Candidate<Row>[] {
  const out: Candidate<Row>[] = []
  const unchatted = (list: readonly Entry[]) => list.filter((one) => !isChatTarget(one.path))
  const files = unchatted(world.files)
  const places = [
    { root: world.root, files, away: 0 },
    ...(world.elsewhere ?? []).map((one) => ({ root: one.root, files: unchatted(one.files), away: LIFT.away })),
  ]
  const shared = sharing(places)
  const place = new Map(world.recent.map((path, index) => [path, index]))
  const recency = (path: string) => {
    const at = place.get(path)
    return at === undefined ? 0 : LIFT.recent * (1 - at / Math.max(world.recent.length, 1))
  }
  const marked = new Set(
    world.bookmarks.filter((one) => one.kind === 'note').map((one) => insideSpace(world.root, one.path)),
  )
  const lifted = (path: string) => recency(path) + (marked.has(path) ? LIFT.bookmarked : 0)
  const open = new Set<string>()
  const openPages = new Set<string>()
  for (const tab of world.tabs) {
    if (tab.path && isChatTarget(tab.path)) continue
    const key = tabKey(tab)
    if (open.has(key)) continue
    open.add(key)
    if (tab.url) openPages.add(tab.url)
    const relative = tab.path ? withinSpace(world.root, tab.path) : null
    const folder = relative ? folderOf(relative) || null : null
    out.push(
      candidate(
        'tab',
        tab.shown,
        { kind: 'tab', tab, folder, shared: shared(shownName(tab.shown).toLowerCase()) },
        world,
        {
          names: tab.url ? [hostOf(addressOf(tab.url))] : [],
          also: [relative ? shownName(relative) : '', tab.url ? addressOf(tab.url) : ''],
          lift: (tab.id === world.active ? LIFT.here : 0) + (tab.path ? lifted(tab.path) : 0),
        },
      ),
    )
  }
  for (const spot of places) {
    for (const entry of recentFirst(spot.files, place)) {
      const reading = readingOf(entry, spot.root)
      if (open.has(reading.key)) continue
      const url = world.addressOf?.(entry.path) ?? null
      const address = url ? foldName(addressOf(url)) : null
      out.push({
        key: reading.key,
        kind: 'note',
        name: reading.name,
        names: address ? [hostOf(address)] : [],
        also: address ? [...reading.also, address] : reading.also,
        lift: lifted(entry.path) + spot.away,
        use: world.worth(reading.key),
        item: { kind: 'note', entry, folder: reading.folder, shared: shared(reading.alike) },
      })
    }
  }
  out.push(...bookmarkCandidates(world, files))
  for (const command of world.commands) {
    const lift =
      (command.disabled ? LIFT.unavailable : 0) +
      (world.focused && command.id.startsWith(`${world.focused}-`) ? LIFT.about : 0)
    out.push(
      candidate('command', command.label, { kind: 'command', command }, world, {
        lift,
        also: command.also ?? [],
      }),
    )
  }
  for (const visit of world.pages) {
    if (openPages.has(visit.url)) continue
    const address = addressOf(visit.url)
    out.push(
      candidate(
        'page',
        visit.title || address,
        { kind: 'page', url: visit.url, title: visit.title || address, address },
        world,
        { names: [hostOf(address)], also: [address], more: visitWeight(visit, world.now) / 4 },
      ),
    )
  }
  for (const host of world.hosts) {
    out.push(
      candidate('host', host.name, { kind: 'host', host }, world, {
        names: host.also,
        also: [host.detail ?? '', host.group ?? ''],
      }),
    )
  }
  const groups = [...new Set(world.hosts.flatMap((host) => (host.group ? [host.group] : [])))]
  for (const group of groups) {
    const hosts = world.hosts.filter((host) => host.group === group)
    out.push(
      candidate('host', group, { kind: 'group', group, hosts }, world, {
        also: hosts.map((host) => host.name),
      }),
    )
  }
  const commanded = new Set(world.commands.map((one) => foldName(one.label)))
  for (const setting of world.settings) {
    if (commanded.has(foldName(setting.label))) continue
    out.push(
      candidate('setting', setting.label, { kind: 'setting', setting }, world, {
        names: setting.names,
        also: [setting.where, ...setting.words],
      }),
    )
  }
  return out
}
function bookmarkCandidates(world: World, listed: readonly Entry[]): Candidate<Row>[] {
  const out: Candidate<Row>[] = []
  const files = new Map(listed.map((one) => [one.path, one]))
  for (const mark of world.bookmarks) {
    if (mark.kind === 'note') continue
    if (mark.kind === 'search' || mark.kind === 'graph') {
      out.push(
        candidate(
          'bookmark',
          mark.text,
          { kind: 'bookmark', mark, label: mark.text, note: null, path: null, file: null },
          world,
        ),
      )
      continue
    }
    const inside = mark.kind === 'block' ? (mark.path.split('#')[0] ?? '') : mark.path
    const path = insideSpace(world.root, inside)
    const folder = mark.kind === 'folder'
    const entry = files.get(path)
    if (!entry && !folder) continue
    const name = entry ? shownName(entry.name) : rowName(inside.split('/').at(-1) ?? inside, true)
    const label = folder ? name : mark.kind === 'heading' ? headingWords(mark.text) : mark.text
    out.push(
      candidate(
        'bookmark',
        label,
        {
          kind: 'bookmark',
          mark,
          label,
          note: folder ? null : name,
          path,
          file: folder ? 'file' : fileMark(entry?.name ?? ''),
        },
        world,
        { also: [folder ? inside : name] },
      ),
    )
  }
  return out
}
export function headingCandidates(
  headings: readonly { line: number; text: string; level: number }[],
  nested: boolean,
): Candidate<Row>[] {
  const top = headings.reduce((least, one) => Math.min(least, one.level), Infinity)
  return headings.map((one) => {
    const text = headingWords(one.text)
    return {
      key: null,
      kind: 'heading',
      name: foldName(text),
      names: [],
      also: [],
      lift: 0,
      use: 0,
      item: {
        kind: 'place',
        line: one.line,
        text,
        depth: nested ? one.level - top : 0,
        hint: null,
      },
    }
  })
}
export function resting(
  all: readonly Candidate<Row>[],
  world: Pick<World, 'recent' | 'active'>,
  last: (key: string) => number | null,
  most: number,
): Row[] {
  const here = (one: Candidate<Row>) => one.item.kind === 'tab' && one.item.tab.id === world.active
  const byKey = new Map<string, Candidate<Row>>()
  for (const one of all) {
    if (one.key && !here(one) && !byKey.has(one.key)) byKey.set(one.key, one)
  }
  const timed: { one: Candidate<Row>; at: number }[] = []
  for (const [key, one] of byKey) {
    const at = last(key)
    if (at !== null) timed.push({ one, at })
  }
  const out = new Set(timed.sort((a, b) => b.at - a.at).map(({ one }) => one))
  for (const path of world.recent) {
    const one = byKey.get(noteKey(path))
    if (one) out.add(one)
  }
  for (const one of all) {
    if (out.size >= most) break
    if (one.item.kind === 'note') out.add(one)
  }
  return [...out].slice(0, most).map((one) => one.item)
}

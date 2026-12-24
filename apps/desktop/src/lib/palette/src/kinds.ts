import { isChatTarget } from '@orden/markdown/links'
import { sought } from '@orden/markdown/sought'
import { headingWords } from '@orden/markdown/escapes'
import { frecency as visitWeight, shownAddress, type Visit } from '@orden/scan/visits'
import type { Bookmark, Entry, FileMark, PaletteDestination, PaletteHost, PaletteSetting } from '@orden/contracts'
import type { Command } from '../../commands/src/api'
import type { TabKind } from '../../documents/src/api'
import { fileMark } from '../../marks/src/api'
import type { Candidate, Kind } from '../../matching/src/api'
import { folderOf, insideSpace, relativeTo, rowName, shownName, withinSpace } from '../../platform/src/api'
import { recentFirst } from '../../ui-kit/src/api'

export interface OpenTab {
  id: string
  kind: TabKind
  path: string | null
  shown: string
  url: string | null
  space: string | null
}
export interface NoteToMake {
  folder: string
  name: string
}
interface Said {
  name: string
  key: string | null
  label: string
  where?: string | null
  shared?: boolean
  path?: string
  file?: FileMark
  url?: string
  hint?: string | null
  depth?: number
  head?: string
}
export type Row = Said &
  (
    | { kind: 'note'; path: string }
    | { kind: 'tab'; tab: OpenTab }
    | { kind: 'command'; command: Command }
    | { kind: 'bookmark'; mark: Bookmark }
    | { kind: 'page' | 'address'; url: string }
    | { kind: 'setting'; setting: PaletteSetting }
    | { kind: 'place'; line: number }
    | { kind: 'make'; make: NoteToMake }
    | { kind: 'host'; host: PaletteHost }
    | { kind: 'group'; hosts: readonly PaletteHost[] }
    | { kind: 'connect'; wanted: PaletteDestination }
  )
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
  addressOf: (path: string) => string | null
  elsewhere: readonly { root: string; files: readonly Entry[] }[]
}
const LIFT = { bookmarked: 6, recent: 8, here: -24, unavailable: -30, about: 12, away: -1 }
const keyed = (key: string) => ({ name: key, key })
const noteKey = (path: string) => `note:${path}`
const pageKey = (url: string) => `page:${url}`
const tabKey = (tab: OpenTab) => (tab.path ? noteKey(tab.path) : tab.url ? pageKey(tab.url) : `tab:${tab.id}`)
const hostOf = (address: string) => address.split('/')[0] ?? address
const folded = (list: readonly (string | null)[]) => list.flatMap((one) => (one ? [sought(one)] : []))
function addressOf(url: string): string {
  try {
    return shownAddress(url)
  } catch {
    return url
  }
}
export const commandRow = (command: Command): Row => ({
  ...keyed(`command:${command.id}`),
  kind: 'command',
  label: command.label,
  hint: command.hint ?? null,
  command,
})
interface Reading {
  root: string
  key: string
  label: string
  folder: string | null
  name: string
  also: string[]
}
const readings = new WeakMap<Entry, Reading>()
function readingOf(entry: Entry, root: string): Reading {
  const kept = readings.get(entry)
  if (kept?.root === root) return kept
  const label = shownName(entry.name)
  const relative = relativeTo(root, entry.path)
  const reading: Reading = {
    root,
    key: noteKey(entry.path),
    label,
    folder: folderOf(relative) || null,
    name: sought(label),
    also: folded([shownName(relative)]),
  }
  readings.set(entry, reading)
  return reading
}
export function candidates(world: World): Candidate<Row>[] {
  const out = new Map<string, Candidate<Row>>()
  const add = (
    kind: Kind,
    item: Row,
    more: { names?: readonly string[]; also?: readonly (string | null)[]; lift?: number; use?: number } = {},
  ) => {
    if (out.has(item.name) && !(item.kind === 'command' && item.command.checked)) return
    out.set(item.name, {
      key: item.key,
      kind,
      name: sought(item.label),
      names: folded(more.names ?? []),
      also: folded(more.also ?? []),
      lift: more.lift ?? 0,
      use: (item.key ? world.worth(item.key) : 0) + (more.use ?? 0),
      item,
    })
  }
  const places = [{ root: world.root, files: world.files, away: 0 }, ...world.elsewhere].map((one) => ({
    away: LIFT.away,
    ...one,
    files: one.files.filter((file) => !isChatTarget(file.path)),
  }))
  const called = new Map<string, number>()
  for (const { root, files } of places) {
    for (const file of files) {
      const { name } = readingOf(file, root)
      called.set(name, (called.get(name) ?? 0) + 1)
    }
  }
  const shared = (name: string) => (called.get(name) ?? 0) > 1
  const place = new Map(world.recent.map((path, index) => [path, index]))
  const marked = new Set(
    world.bookmarks.filter((one) => one.kind === 'note').map((one) => insideSpace(world.root, one.path)),
  )
  const lifted = (path: string) => {
    const at = place.get(path)
    const recent = at === undefined ? 0 : LIFT.recent * (1 - at / world.recent.length)
    return recent + (marked.has(path) ? LIFT.bookmarked : 0)
  }
  const open = new Set<string>()
  for (const tab of world.tabs) {
    const key = tabKey(tab)
    if (open.has(key) || (tab.path && isChatTarget(tab.path))) continue
    open.add(key)
    const relative = tab.path ? withinSpace(world.root, tab.path) : null
    const address = tab.url ? addressOf(tab.url) : null
    add(
      'tab',
      {
        name: `tab:${tab.id}`,
        key,
        kind: 'tab',
        label: tab.shown,
        where: relative ? folderOf(relative) : null,
        shared: shared(sought(shownName(tab.shown))),
        tab,
      },
      {
        names: address ? [hostOf(address)] : [],
        also: [relative && shownName(relative), address],
        lift: (tab.id === world.active ? LIFT.here : 0) + (tab.path ? lifted(tab.path) : 0),
      },
    )
  }
  for (const { root, files, away } of places) {
    for (const entry of recentFirst(files, world.recent, (one) => one.path)) {
      const { key, label, folder, name, also } = readingOf(entry, root)
      if (open.has(key) || out.has(key)) continue
      const url = world.addressOf(entry.path)
      const address = url ? sought(addressOf(url)) : null
      out.set(key, {
        key,
        kind: 'note',
        name,
        names: address ? [hostOf(address)] : [],
        also: address ? [...also, address] : also,
        lift: lifted(entry.path) + away,
        use: world.worth(key),
        item: {
          ...keyed(key),
          kind: 'note',
          label,
          where: folder,
          shared: shared(name),
          path: entry.path,
          file: fileMark(entry.name),
        },
      })
    }
  }
  const files = new Map(places[0]?.files.map((one) => [one.path, one]))
  for (const mark of world.bookmarks) {
    if (mark.kind === 'note') continue
    const row = { ...keyed(`bookmark:${mark.kind}:${mark.path}#${mark.text}`), kind: 'bookmark' as const, mark }
    const inside = mark.kind === 'block' ? (mark.path.split('#')[0] ?? '') : mark.path
    const path = insideSpace(world.root, inside)
    const entry = files.get(path)
    if (mark.kind === 'search' || mark.kind === 'graph') add('bookmark', { ...row, label: mark.text })
    else if (mark.kind === 'folder') {
      const label = rowName(inside.split('/').at(-1) ?? inside, true)
      add('bookmark', { ...row, label, path, file: 'file' }, { also: [inside] })
    } else if (entry) {
      const label = mark.kind === 'heading' ? headingWords(mark.text) : mark.text
      const where = shownName(entry.name)
      add('bookmark', { ...row, label, where, path, file: fileMark(entry.name) }, { also: [where] })
    }
  }
  for (const command of world.commands) {
    const about = world.focused && command.id.startsWith(`${world.focused}-`)
    add('command', commandRow(command), {
      also: command.also ?? [],
      lift: (command.disabled ? LIFT.unavailable : 0) + (about ? LIFT.about : 0),
    })
  }
  for (const visit of world.pages) {
    if (world.tabs.some((tab) => tab.url === visit.url)) continue
    const address = addressOf(visit.url)
    const label = visit.title || address
    add(
      'page',
      {
        ...keyed(pageKey(visit.url)),
        kind: 'page',
        label,
        where: label === address ? null : address,
        file: 'web',
        url: visit.url,
      },
      { names: [hostOf(address)], also: [address], use: visitWeight(visit, world.now) / 4 },
    )
  }
  for (const host of world.hosts) {
    add(
      'host',
      { ...keyed(`host:${host.id}`), kind: 'host', label: host.name, where: host.detail, host },
      { names: host.also, also: [host.detail, host.group] },
    )
  }
  for (const group of new Set(world.hosts.map((host) => host.group))) {
    if (!group) continue
    const hosts = world.hosts.filter((host) => host.group === group)
    add(
      'host',
      { ...keyed(`hosts:${group}`), kind: 'group', label: group, where: 'Open all', hosts },
      { also: hosts.map((host) => host.name) },
    )
  }
  const commanded = new Set(world.commands.map((one) => sought(one.label)))
  for (const setting of world.settings) {
    const { section, label, where, names, words } = setting
    if (commanded.has(sought(label))) continue
    add(
      'setting',
      { ...keyed(`setting:${section}/${label}`), kind: 'setting', label, where, setting },
      { names, also: [where, ...words] },
    )
  }
  return [...out.values()]
}
export function headingCandidates(
  headings: readonly { line: number; text: string; level: number }[],
  nested: boolean,
): Candidate<Row>[] {
  const top = headings.reduce((least, one) => Math.min(least, one.level), Infinity)
  return headings.map(({ line, text, level }) => {
    const label = headingWords(text)
    const depth = nested ? level - top : 0
    return {
      key: null,
      kind: 'heading',
      name: sought(label),
      names: [],
      also: [],
      lift: 0,
      use: 0,
      item: { name: `place:${String(line)}`, key: null, kind: 'place', label, line, depth },
    }
  })
}
export function resting(
  all: readonly Candidate<Row>[],
  { recent, active }: Pick<World, 'recent' | 'active'>,
  last: (key: string) => number | null,
  most: number,
): Row[] {
  const rows = new Map<string, Row>()
  for (const { key, item } of all) {
    if (key && !(item.kind === 'tab' && item.tab.id === active)) rows.set(key, item)
  }
  const used = [...rows].map(([key, row]) => ({ row, at: last(key) ?? 0 })).filter((one) => one.at)
  return [
    ...new Set([
      ...used.sort((a, b) => b.at - a.at).map((one) => one.row),
      ...recent.flatMap((path) => rows.get(noteKey(path)) ?? []),
      ...[...rows.values()].filter((row) => row.kind === 'note'),
    ]),
  ].slice(0, most)
}

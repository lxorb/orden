import { asRecord, isRecord } from '../../platform/src/api'
import { readBookmarks } from './firefox'
import { list, parsedJson, type Said, text } from './said'
import type { Sidebar, SidebarFolder, SidebarSpace, SidebarTab } from './sidebar'
import { containerOf, Made, shownEntry, siteMark } from './sidebar-made'

export function readZenSession(said: unknown, places: unknown = null): Sidebar | null {
  if (!isRecord(said)) return null
  const sidebar = Array.isArray(said.spaces) ? said : fromWindows(list(said.windows))
  const own = list(sidebar.spaces)
  const kept = asRecord(places)
  const spaces = (own.length ? own : list(kept.spaces).map(spaceRow))
    .map((one, at) => ({ one, position: placeOf(one, at) }))
    .sort((a, b) => a.position - b.position)
    .flatMap(({ one }) => spaceOf(one) ?? [])
  if (!spaces.length) return null
  const folders = list(sidebar.folders)
  const tabs = list(sidebar.tabs)
  if (own.length || !isRecord(places)) {
    return { spaces, folders: folders.flatMap((one) => folderOf(one) ?? []), tabs: tabsOf(tabs) }
  }
  return pinnedIn(spaces, folders, tabs, list(kept.pins))
}
export function withBookmarks(sidebar: Sidebar, places: unknown): Sidebar {
  const [first] = sidebar.spaces
  const { bookmarks, assigned } = asRecord(places)
  if (!first || !isRecord(bookmarks)) return sidebar
  const order = sidebar.spaces.map((one) => one.id)
  const shown = new Map<string, string>()
  for (const row of list(assigned)) {
    const guid = text(row.bookmark_guid)
    const space = text(row.workspace_uuid)
    if (!guid || !space || !order.includes(space)) continue
    const held = shown.get(guid)
    if (held === undefined || order.indexOf(space) < order.indexOf(held)) shown.set(guid, space)
  }
  const made = new Made(first.id)
  readBookmarks(bookmarks, made, (guid, around) => shown.get(guid ?? '') ?? around)
  return {
    ...sidebar,
    folders: [...sidebar.folders, ...made.kept()],
    tabs: [...sidebar.tabs, ...made.tabs],
    dropped: (sidebar.dropped ?? 0) + made.dropped,
  }
}
const placeOf = (one: Said, otherwise: number): number => {
  const position = Number(one.position)
  return Number.isFinite(position) ? position : otherwise
}
function fromWindows(windows: Said[]): Said {
  const normal = windows.filter((one) => !one.isPrivate && !one.isPopup && !one.isTaskbarTab)
  const first = normal.find((one) => list(one.spaces).length) ?? normal[0]
  return { ...first, tabs: normal.flatMap((one) => list(one.tabs)) }
}
const spaceRow = (row: Said): Said => ({
  ...row,
  containerTabId: row.container_id,
  theme: { gradientColors: parsed(row.theme_colors) },
})
const parsed = (value: unknown): unknown => (typeof value === 'string' ? parsedJson(value) : value)
function spaceOf(one: Said): SidebarSpace | null {
  const id = text(one.uuid)
  if (!id) return null
  return {
    id,
    name: text(one.name) ?? 'Zen',
    icon: text(one.icon),
    colour: colourOf(one.theme),
    container: containerOf(one.containerTabId),
  }
}
function colourOf(theme: unknown): [number, number, number] | null {
  const dots = list(asRecord(theme).gradientColors)
  const dot = dots.find((one) => one.isPrimary === true) ?? dots[0]
  const c = dot?.c
  if (!Array.isArray(c) || c.length < 3) return null
  const rgb = c.slice(0, 3).map(Number)
  return rgb.every((one) => Number.isFinite(one)) ? (rgb as [number, number, number]) : null
}
function folderOf(one: Said): SidebarFolder | null {
  const id = text(one.id)
  if (!id) return null
  return {
    id,
    name: text(one.name) ?? 'Folder',
    icon: text(one.userIcon),
    parent: text(one.parentId),
    space: text(one.workspaceId),
    split: one.splitViewGroup === true,
  }
}
const flag = (value: unknown): boolean => value === true || value === 'true' || value === 1
const idOf = (one: Said): string | null => text(one.zenSyncId) ?? text(one.zenPinnedId)
function tabsOf(tabs: Said[]): SidebarTab[] {
  const kept = new Map<string, SidebarTab | null>()
  tabs.forEach((one, at) => {
    if (flag(one.zenIsEmpty) || flag(one.zenIsGlance)) return
    const key = idOf(one) ?? `#${at}`
    if (!kept.get(key)) kept.set(key, tabOf(one))
  })
  return [...kept.values()].flatMap((one) => one ?? [])
}
function tabOf(one: Said): SidebarTab | null {
  const entry = shownEntry(one)
  const initial = asRecord(one._zenPinnedInitialState)
  const first = asRecord(initial.entry ?? parsed(one.zenPinnedEntry))
  const url = text(entry?.url) ?? text(one.userTypedValue) ?? text(first.url)
  if (!url || url === 'about:blank') return null
  const essential = flag(one.zenEssential)
  const home = text(first.url)
  return {
    title: text(one.zenStaticLabel) ?? text(entry?.title) ?? text(first.title) ?? url,
    url,
    home: home && home !== url ? home : null,
    icon: siteMark(one.image) ?? siteMark(initial.image) ?? siteMark(one.zenPinnedIcon),
    pinned: essential || flag(one.pinned),
    essential,
    space: essential ? null : text(one.zenWorkspace),
    folder: text(one.groupId),
    container: containerOf(one.userContextId),
  }
}
function pinnedIn(spaces: SidebarSpace[], folders: Said[], tabs: Said[], pins: Said[]): Sidebar {
  const pinOf = new Map(folders.map((one) => [text(one.id), text(one.pinId)]))
  const byPin = new Map<string, Said>()
  for (const one of tabs) {
    const id = text(one.zenPinnedId)
    if (id && !byPin.has(id)) byPin.set(id, one)
  }
  const rows = pins.sort(
    (a, b) => Number(flag(b.is_essential)) - Number(flag(a.is_essential)) || placeOf(a, 0) - placeOf(b, 0),
  )
  const pinned = rows
    .filter((one) => !flag(one.is_group))
    .flatMap((pin): SidebarTab[] => {
      const id = text(pin.uuid)
      const held = id ? byPin.get(id) : undefined
      const read = held ? tabOf(held) : null
      const url = read?.url ?? text(pin.url)
      if (!url || url === 'about:blank') return []
      const essential = flag(pin.is_essential)
      const named = flag(pin.edited_title) ? text(pin.title) : null
      return [
        {
          title: named ?? read?.title ?? text(pin.title) ?? url,
          url,
          home: read?.home ?? null,
          icon: read?.icon ?? null,
          pinned: true,
          essential,
          space: essential ? null : text(pin.workspace_uuid),
          folder: text(pin.folder_parent_uuid),
          container: containerOf(pin.container_id),
        },
      ]
    })
  const pinIds = new Set(rows.map((one) => text(one.uuid)))
  const rest = tabsOf(tabs.filter((one) => !pinIds.has(text(one.zenPinnedId)))).map((tab) => ({
    ...tab,
    folder: tab.folder === null ? null : (pinOf.get(tab.folder) ?? tab.folder),
  }))
  const pinFolders = rows.filter((one) => flag(one.is_group)).flatMap((one) => pinFolderOf(one) ?? [])
  const made = new Set(pinFolders.map((one) => one.id))
  const others = folders.filter((one) => !made.has(pinOf.get(text(one.id)) ?? '')).flatMap((one) => folderOf(one) ?? [])
  return { spaces, folders: [...pinFolders, ...others], tabs: [...pinned, ...rest] }
}
const pinFolderOf = (pin: Said): SidebarFolder | null =>
  folderOf({
    id: pin.uuid,
    name: pin.title,
    userIcon: pin.folder_icon,
    parentId: pin.folder_parent_uuid,
    workspaceId: pin.workspace_uuid,
  })

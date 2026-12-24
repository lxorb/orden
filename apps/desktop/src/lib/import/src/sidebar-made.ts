import { isWebAddress } from '@orden/scan/web-address'
import { type Said, list, text } from './said'
import type { Sidebar, SidebarFolder, SidebarTab } from './sidebar'
import { tried } from '../../platform/src/api'

export const WORDS = {
  bookmarks: 'Bookmarks',
  savedGroups: 'Saved groups',
  group: 'Tab group',
  toolbar: 'Bookmarks toolbar',
  bar: 'Bookmarks bar',
  menu: 'Bookmarks menu',
  other: 'Other bookmarks',
  mobile: 'Mobile bookmarks',
  favorites: 'Favorites',
  readingList: 'Reading List',
}
export function siteMark(value: unknown): string | null {
  const said = text(value)
  if (!said?.startsWith('moz-remote-image:')) return said
  const query = said.slice(said.indexOf('?') + 1)
  return said.includes('?') ? text(new URLSearchParams(query).get('url')) : null
}
function untitled(url: string): string {
  const at = tried(() => new URL(url))
  return at ? `${at.host.replace(/^www\./, '')}${at.pathname.replace(/\/$/, '')}${at.search}` : url
}
export function containerOf(value: unknown): number {
  const said = Number(value)
  return Number.isInteger(said) && said > 0 ? said : 0
}
export function shownEntry(tab: Said): Said | undefined {
  const entries = list(tab.entries)
  return entries[Math.min(Math.max(Number(tab.index) || entries.length, 1), entries.length) - 1]
}
export function dateAt(millis: number): Date | null {
  const when = new Date(millis)
  return millis > 0 && !Number.isNaN(when.getTime()) ? when : null
}
const SPACE = 'browser'
const DEEPEST = 64
interface Step {
  key: string
  name: string
}
export const BOOKMARKS: Step = { key: 'bookmarks', name: WORDS.bookmarks }
interface Mark {
  title: string | null
  url?: string | null
  added?: Date | null
  key?: string | null
  inside?: Said[]
  space?: string
}
export class Made {
  readonly tabs: SidebarTab[] = []
  private readonly folders = new Map<string, SidebarFolder>()
  dropped = 0
  constructor(readonly space = SPACE) {}
  folder(id: string, name: string, parent: string | null, space = this.space) {
    if (!this.folders.has(id)) this.folders.set(id, { id, name, icon: null, parent, space, split: false })
  }
  marks(nodes: Said[], steps: readonly Step[], read: (node: Said, space: string) => Mark | null, space = this.space) {
    if (steps.length > DEEPEST) return
    for (const [at, node] of nodes.entries()) {
      const mark = read(node, space)
      const here = mark?.space ?? space
      if (mark?.inside) {
        const key = `bookmark:${mark.key ?? `${steps.at(-1)?.key ?? ''}/${at}`}`
        this.marks(mark.inside, [...steps, { key, name: mark.title ?? WORDS.other }], read, here)
      } else if (mark?.url) {
        const added = mark.added ? { added: mark.added } : {}
        this.tab({ title: mark.title ?? '', url: mark.url, folder: this.within(steps, here), space: here, ...added })
      }
    }
  }
  private within(steps: readonly Step[], space: string): string | null {
    let parent: string | null = null
    for (const step of steps) {
      const id = space === this.space ? step.key : `${step.key}@${space}`
      this.folder(id, step.name, parent, space)
      parent = id
    }
    return parent
  }
  tab(tab: Pick<SidebarTab, 'title' | 'url'> & Partial<SidebarTab>) {
    if (!isWebAddress(tab.url)) {
      this.dropped++
      return
    }
    const title = tab.title.trim() && tab.title !== tab.url ? tab.title : untitled(tab.url)
    const plain = { home: null, icon: null, pinned: false, essential: false, folder: null, container: 0 }
    this.tabs.push({ ...plain, space: this.space, ...tab, title })
  }
  kept(): SidebarFolder[] {
    const full = new Set<string>()
    for (const tab of this.tabs) {
      for (let at = tab.folder; at && !full.has(at); at = this.folders.get(at)?.parent ?? null) full.add(at)
    }
    return [...this.folders.values()].filter((one) => full.has(one.id))
  }
  sidebar(name: string): Sidebar {
    return {
      spaces: [{ id: this.space, name, icon: null, colour: null, container: 0 }],
      folders: this.kept(),
      tabs: this.tabs,
      dropped: this.dropped,
    }
  }
}

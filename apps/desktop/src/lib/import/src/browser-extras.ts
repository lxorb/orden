import { invoke, isRecord, parsed, quietly } from '../../platform/src/api'
import { lostLine } from './counted'
import { text } from './said'
import type { Sidebar } from './sidebar'

const marked = (icon: string | null): boolean => icon?.startsWith('data:image/') ?? false
export async function withMarks(sidebar: Sidebar, browser: string, profile: string): Promise<Sidebar> {
  const pages = [...new Set(sidebar.tabs.filter((tab) => !marked(tab.icon)).map((tab) => tab.url))]
  if (!pages.length) return sidebar
  const marks = await invoke<string>('read_browser_icons', { browser, profile, pages }).then(parsed).catch(quietly)
  if (!isRecord(marks)) return sidebar
  return {
    ...sidebar,
    tabs: sidebar.tabs.map((tab) => {
      const mark = text(marks[tab.url])
      return mark && !marked(tab.icon) ? { ...tab, icon: mark } : tab
    }),
  }
}
export const droppedLine = (sidebar: Sidebar): string[] =>
  lostLine(sidebar.dropped ?? 0, 'page not on the web stays', 'pages not on the web stay', ' behind')

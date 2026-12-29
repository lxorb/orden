import { portOf } from '@orden/contracts'
import { links } from '../../link-index/src/api'
import { picturesDrawn, quietly } from '../../platform/src/api'
import { readingHtml, unreadableHtml } from '../../reading/src/api'
import { placeOf, trustsHtmlIn } from '../../sharing/src/api'
import { noteBehind, protection } from '../../protect/src/api'
import { theme } from '../../theme/src/api'
import { workspace } from '../../workspace/src/api'
import type { Tab } from '../../documents/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import type { Size } from './layout'

const READ_SCALE = 0.72
const READ_LEAST = 170
export const readBy = (wide: number, zoom: number): number => Math.max(zoom / READ_SCALE, READ_LEAST / wide)
const LINE_HIGH = 18
const LINE = 120
const GUESS = { w: 1100, h: 800 }
const AT_ONCE = 600_000
export interface Asked {
  key: readonly unknown[] | null
  make: () => Promise<string | null>
}
const kept = new Map<string, { key: Asked['key']; made: string }>()
const sizes = new Map<string, Size>()
export const keptOf = (id: string): string => kept.get(id)?.made ?? ''
const drawnAs = (tab: Tab) => TAB_KINDS[tab.kind].preview
export const locked = (tab: Tab): boolean => protection.locked(noteBehind(tab))
export const readsUp = (tab: Tab): boolean => ['reading', 'picture'].includes(drawnAs(tab)) && !locked(tab)
export function topOf(doc: string, title: string, lines: number): string {
  let to = doc.indexOf('\n')
  for (let line = 0; line < lines && to >= 0; line++) to = doc.indexOf('\n', to + 1)
  const read = doc.slice(0, Math.min(to < 0 ? doc.length : to, (lines + 1) * LINE))
  const [head = '', ...rest] = read.split('\n')
  const named = /^#\s+(.*)$/.exec(head.trim())?.[1]?.trim()
  return named?.toLowerCase() === title.trim().toLowerCase() ? rest.join('\n').replace(/^\s*\n/, '') : read
}
function reading(tab: Tab, height: number): Asked {
  const text = topOf(tab.doc, tab.shown, Math.ceil(height / LINE_HIGH))
  const scheme = theme.current
  const trusted = trustsHtmlIn(tab.note)
  return {
    key: [links.locksSeen(), picturesDrawn(), scheme, trusted, text],
    make: () =>
      readingHtml({ text, path: placeOf(tab.note) }, scheme, trusted).catch((error: unknown) => {
        quietly(error)
        return unreadableHtml(text)
      }),
  }
}
function picture(tab: Tab, { w, h }: Size): Asked | null {
  const port = portOf('canvas.pictures')
  if (!port.ok) return null
  const camera = tab.camera ? { x: tab.camera.x, y: tab.camera.y, scale: tab.camera.scale } : null
  const [width, height, text] = [Math.round(w), Math.round(h), tab.doc]
  return {
    key: [theme.current, width, height, camera?.x, camera?.y, camera?.scale, text],
    make: async () => {
      const { shown: name } = tab
      const path = placeOf(tab.note)
      const space = typeof path === 'object' ? null : workspace.spaceOfTab(tab)
      const root = workspace.spaces.find((one) => one.id === space)?.root ?? null
      const pages = tab.kind === 'pages'
      const kept = () => (pages || typeof path !== 'string' ? null : port.value.view(path).catch(quietly))
      const seen = camera ?? (await kept()) ?? null
      const look = pages
        ? ({ kind: 'top', width, height } as const)
        : ({ kind: 'camera', camera: seen, width, height } as const)
      return port.value.svg({ text, name, path, root, look })
    },
  }
}
function scrollback(tab: Tab): Asked | null {
  const port = portOf('terminal.previews')
  if (!port.ok) return null
  const asked = { id: tab.id, doc: tab.doc, home: tab.note.home }
  return { key: null, make: async () => (await port.value.scrollback(asked))?.text ?? null }
}
export function askOf(tab: Tab, size: Size): Asked | null {
  const how = drawnAs(tab)
  if (how === 'reading') return reading(tab, size.h)
  if (how === 'picture') return picture(tab, size)
  return how === 'scrollback' ? scrollback(tab) : null
}
export async function madeOf(tab: Tab, { key, make }: Asked): Promise<string> {
  const known = kept.get(tab.id)
  if (known?.key && key?.every((one, i) => one === known.key?.[i])) return known.made
  const made = (await make().catch(quietly)) ?? ''
  kept.set(tab.id, { key, made })
  return made
}
export function sized(id: string, w: number, h: number) {
  if (w > 0 && h > 0) sizes.set(id, { w, h })
}
const shut = (tab: Tab) => tab.inPrivate || locked(tab)
export async function warmed(tabs: readonly Tab[], open: readonly Tab[] = tabs): Promise<void> {
  for (const tab of tabs) {
    const asked = shut(tab) ? null : askOf(tab, sizes.get(tab.id) ?? GUESS)
    if (!asked) continue
    await madeOf(tab, asked)
    await new Promise((go) => setTimeout(go, 0))
  }
  for (const all of [kept, sizes]) for (const id of all.keys()) if (!open.some((tab) => tab.id === id)) all.delete(id)
}
export const screensWarmed = (tabs: readonly Tab[]) =>
  warmed(
    tabs.filter((tab) => drawnAs(tab) === 'scrollback'),
    tabs,
  )
export const costOf = (tab: Tab, face: number): number => 1000 + face + keptOf(tab.id).length
export function atOnce(costs: readonly number[]): number {
  let spent = 0
  const over = costs.findIndex((cost) => (spent += cost) > AT_ONCE)
  return over < 0 ? costs.length : over
}

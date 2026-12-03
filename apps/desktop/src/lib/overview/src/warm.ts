import { portOf, type ScreenPreview } from '@orden/contracts'
import { links } from '../../link-index/src/api'
import { picturesDrawn } from '../../platform/src/api'
import { readingHtml, unreadableHtml } from '../../reading/src/api'
import { trustsHtmlIn } from '../../sharing/src/api'
import { noteBehind, protection } from '../../protect/src/api'
import { type Scheme, theme } from '../../theme/src/api'
import { workspace } from '../../workspace/src/api'
import type { Tab } from '../../documents/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { scrollbackOf, topOf } from './previews'

const LINE_HIGH = 18
const GUESS = { w: 1100, h: 800 }
const AT_ONCE = 600_000
interface Made {
  key: string
  made: string
}
export interface ReadingAsk {
  text: string
  scheme: Scheme
  trusted: boolean
  key: string
}
export interface PictureAsk {
  camera: { x: number; y: number; scale: number } | null
  wide: number
  tall: number
  text: string
  key: string
}
const readings = new Map<string, Made>()
const pictures = new Map<string, Made>()
const screens = new Map<string, ScreenPreview>()
const sizes = new Map<string, { w: number; h: number }>()
export const keptReading = (id: string): string => readings.get(id)?.made ?? ''
export const keptPicture = (id: string): string => pictures.get(id)?.made ?? ''
export const keptScreen = (id: string): ScreenPreview | null => screens.get(id) ?? null
export function readingAsk(tab: Tab, height: number): ReadingAsk {
  const text = topOf(tab.doc, tab.shown, Math.ceil(height / LINE_HIGH))
  const scheme = theme.current
  const trusted = trustsHtmlIn(tab.note)
  const locks = links.locksSeen()
  const drawn = picturesDrawn()
  return {
    text,
    scheme,
    trusted,
    key: `${locks}\u0000${String(drawn)}\u0000${scheme}\u0000${String(trusted)}\u0000${text}`,
  }
}
export async function readingOf(tab: Tab, asked: ReadingAsk): Promise<string> {
  const known = readings.get(tab.id)
  if (known?.key === asked.key) return known.made
  const html = await readingHtml({ text: asked.text, path: tab.path }, asked.scheme, asked.trusted).catch(() =>
    unreadableHtml(asked.text),
  )
  readings.set(tab.id, { key: asked.key, made: html })
  return html
}
export function pictureAsk(tab: Tab, width: number, height: number): PictureAsk {
  const camera = tab.camera ? { x: tab.camera.x, y: tab.camera.y, scale: tab.camera.scale } : null
  const wide = Math.round(width)
  const tall = Math.round(height)
  return {
    camera,
    wide,
    tall,
    text: tab.doc,
    key: `${theme.current}\u0000${String(wide)}x${String(tall)}\u0000${JSON.stringify(camera)}\u0000${tab.doc}`,
  }
}
export async function pictureOf(tab: Tab, asked: PictureAsk): Promise<string> {
  const known = pictures.get(tab.id)
  if (known?.key === asked.key) return known.made
  const port = portOf('canvas.pictures')
  if (!port.ok) return known?.made ?? ''
  const path = tab.path
  const root = workspace.spaces.find((one) => one.id === workspace.spaceOfTab(tab))?.root ?? null
  const seen = asked.camera || tab.kind === 'pages' || !path ? Promise.resolve(asked.camera) : port.value.view(path)
  const svg = await seen
    .catch(() => null)
    .then((kept) =>
      port.value.svg({
        text: asked.text,
        name: tab.shown,
        path,
        root,
        note: path,
        look:
          tab.kind === 'pages'
            ? { kind: 'top', width: asked.wide, height: asked.tall }
            : { kind: 'camera', camera: kept, width: asked.wide, height: asked.tall },
      }),
    )
    .catch(() => null)
  pictures.set(tab.id, { key: asked.key, made: svg ?? '' })
  return svg ?? ''
}
export async function screenOf(tab: Tab): Promise<ScreenPreview | null> {
  const screen = await scrollbackOf(tab)
  if (screen) screens.set(tab.id, screen)
  else screens.delete(tab.id)
  return screen
}
export function sized(id: string, w: number, h: number) {
  if (w > 0 && h > 0) sizes.set(id, { w, h })
}
const shut = (tab: Tab) => tab.inPrivate || protection.locked(noteBehind(tab))
export async function warmed(tabs: readonly Tab[], open: readonly Tab[] = tabs): Promise<void> {
  for (const tab of tabs) {
    if (shut(tab)) continue
    const how = TAB_KINDS[tab.kind].preview
    const { w, h } = sizes.get(tab.id) ?? GUESS
    if (how === 'reading') await readingOf(tab, readingAsk(tab, h))
    else if (how === 'picture') await pictureOf(tab, pictureAsk(tab, w, h))
    else if (how === 'scrollback') await screenOf(tab)
    else continue
    await new Promise((go) => setTimeout(go, 0))
  }
  for (const id of [...readings.keys(), ...pictures.keys(), ...screens.keys()]) {
    if (open.some((tab) => tab.id === id)) continue
    readings.delete(id)
    pictures.delete(id)
    screens.delete(id)
    sizes.delete(id)
  }
}
export function screensWarmed(tabs: readonly Tab[]): Promise<unknown> {
  return Promise.all(tabs.filter((tab) => TAB_KINDS[tab.kind].preview === 'scrollback' && !shut(tab)).map(screenOf))
}
export function costOf(tab: Tab, kept: number): number {
  return (
    1000 +
    kept +
    (readings.get(tab.id)?.made.length ?? 0) +
    (pictures.get(tab.id)?.made.length ?? 0) +
    (screens.get(tab.id)?.text.length ?? 0)
  )
}
export function atOnce(costs: readonly number[]): number {
  let spent = 0
  for (const [index, cost] of costs.entries()) {
    spent += cost
    if (spent > AT_ONCE) return index
  }
  return costs.length
}

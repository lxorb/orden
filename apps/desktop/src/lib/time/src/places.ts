import { brandIcon, siteBrand } from '../../ui-kit/src/api'
import { isTabKind, TAB_KINDS, type TabKind } from '../../tab-kinds/src/api'

export const OWN_ICON = `${import.meta.env.BASE_URL}icon-256.png`
export const ownApp = (key: string): boolean => key.trim().toLowerCase() === 'orden'
export function tabKindOf(key: string): TabKind | null {
  const named = /^([a-z-]+):/.exec(key)?.[1]
  if (named && isTabKind(named)) return named
  const lower = key.toLowerCase()
  const found = (Object.keys(TAB_KINDS) as TabKind[]).find((kind) => {
    const ending = TAB_KINDS[kind].extension
    return ending !== null && lower.endsWith(ending)
  })
  return found ?? null
}

const APPS: Readonly<Record<string, readonly [title: string, ...called: string[]]>> = {
  orden: ['Orden', 'orden'],
  firefox: ['Firefox', 'firefox'],
  firefoxbrowser: ['Firefox', 'firefox developer edition'],
  googlechrome: ['Google Chrome', 'chrome', 'google chrome', 'chromium'],
  visualstudiocode: ['Visual Studio Code', 'code', 'visual studio code'],
  slack: ['Slack', 'slack'],
  spotify: ['Spotify', 'spotify'],
  discord: ['Discord', 'discord'],
  zedindustries: ['Zed', 'zed'],
  obsidian: ['Obsidian', 'obsidian'],
  notion: ['Notion', 'notion'],
  figma: ['Figma', 'figma'],
  telegram: ['Telegram', 'telegram', 'telegram desktop'],
  whatsapp: ['WhatsApp', 'whatsapp'],
  signal: ['Signal', 'signal'],
  thunderbird: ['Thunderbird', 'thunderbird'],
  steam: ['Steam', 'steam'],
  microsoftteams: ['Microsoft Teams', 'teams', 'microsoft teams'],
  brave: ['Brave', 'brave', 'brave browser'],
  safari: ['Safari', 'safari'],
  microsoftedge: ['Microsoft Edge', 'edge', 'msedge', 'microsoft edge'],
  vlcmediaplayer: ['VLC', 'vlc'],
  gimp: ['GIMP', 'gimp'],
  blender: ['Blender', 'blender'],
  zoom: ['Zoom', 'zoom'],
}
const SLUGS = new Map(Object.entries(APPS).flatMap(([slug, [, ...called]]) => called.map((name) => [name, slug])))
const slugOf = (name: string): string | undefined => SLUGS.get(name.trim().toLowerCase())
export const appName = (key: string, label: string): string =>
  APPS[slugOf(key) ?? slugOf(label) ?? '']?.[0] ?? label.charAt(0).toLocaleUpperCase() + label.slice(1)
export function siteIcon(host: string): string | null {
  const slug = siteBrand(`https://${host}`)
  return slug ? brandIcon(slug) : null
}
export function appIcon(key: string): string | null {
  const slug = slugOf(key)
  return slug ? brandIcon(slug) : null
}
export function lightness(pixels: ArrayLike<number>): number | null {
  let sum = 0
  let weight = 0
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    const alpha = (pixels[at + 3] ?? 0) / 255
    if (alpha < 0.5) continue
    const [red, green, blue] = [pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0]
    sum += ((0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255) * alpha
    weight += alpha
  }
  return weight > 0 ? sum / weight : null
}
export type Plate = 'light' | 'dark' | null
export const UNSEEN = 'unseen'
export function plateFor(light: number | typeof UNSEEN | null, scheme: 'light' | 'dark'): Plate {
  if (light === UNSEEN) return scheme === 'dark' ? 'light' : null
  if (light === null) return null
  if (scheme === 'dark' && light < 0.3) return 'light'
  if (scheme === 'light' && light > 0.85) return 'dark'
  return null
}

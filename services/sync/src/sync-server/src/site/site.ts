import { objectIn } from '../body'

const MOST_FOLDERS = 100
const LONGEST_PATH = 300
const LONGEST_TEXT = 400
const LONGEST_NAME = 60
const LONGEST_URL = 400
const LONGEST_ICON = 8 * 1024
export const SVG_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
type Otherwise = 'all' | 'none'
interface SiteRules {
  include: string[]
  exclude: string[]
  otherwise: Otherwise
}
interface SitePassword {
  salt: string
  hash: string
  key: string
  at: number
}
interface SiteAnalytics {
  url: string
  domain?: string
}
export interface Site {
  rules: SiteRules
  description?: string
  image?: string
  icon?: string
  theme?: { name: string; hash: string }
  analytics?: SiteAnalytics
  password?: SitePassword
}
const DEFAULT_RULES: SiteRules = { include: [], exclude: [], otherwise: 'all' }
function cleanFolder(value: string): string {
  return value
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/')
    .slice(0, LONGEST_PATH)
}
function folders(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const cleaned = value
    .filter((one): one is string => typeof one === 'string')
    .map((one) => cleanFolder(one))
    .filter(Boolean)
  return [...new Set(cleaned)].slice(0, MOST_FOLDERS)
}
function words(value: unknown, longest = LONGEST_TEXT): string | undefined {
  if (typeof value !== 'string') return undefined
  const said = value.replace(/\s+/g, ' ').trim()
  return said ? said.slice(0, longest) : undefined
}
function isCounterUrl(url: string | undefined): url is string {
  return url !== undefined && /^https:\/\//i.test(url) && URL.canParse(url)
}
export function readSite(raw: string | null | undefined): Site {
  const held = objectIn(raw)
  if (!held) return { rules: DEFAULT_RULES }
  const given = (held.rules ?? {}) as Record<string, unknown>
  const site: Site = {
    rules: {
      include: folders(given.include),
      exclude: folders(given.exclude),
      otherwise: given.otherwise === 'none' ? 'none' : 'all',
    },
  }
  const description = words(held.description)
  if (description) site.description = description
  const image = words(held.image, 500)
  if (image) site.image = image
  const icon = typeof held.icon === 'string' ? held.icon.slice(0, LONGEST_ICON) : ''
  if (icon.startsWith('<svg')) site.icon = icon
  const theme = held.theme as Record<string, unknown> | undefined
  const themeName = words(theme?.name, LONGEST_NAME)
  const themeHash = words(theme?.hash, 64)
  if (themeName && themeHash && /^[a-f0-9]{64}$/.test(themeHash)) {
    site.theme = { name: themeName, hash: themeHash }
  }
  const analytics = held.analytics as Record<string, unknown> | undefined
  const url = words(analytics?.url, LONGEST_URL)
  if (isCounterUrl(url)) {
    const domain = words(analytics?.domain, LONGEST_NAME)
    site.analytics = { url, ...(domain ? { domain } : {}) }
  }
  const password = held.password as Record<string, unknown> | undefined
  if (
    password &&
    typeof password.salt === 'string' &&
    typeof password.hash === 'string' &&
    typeof password.key === 'string'
  ) {
    site.password = {
      salt: password.salt,
      hash: password.hash,
      key: password.key,
      at: typeof password.at === 'number' ? password.at : 0,
    }
  }
  return site
}
export function presentSite(site: Site) {
  return {
    rules: site.rules,
    ...(site.description === undefined ? {} : { description: site.description }),
    ...(site.image === undefined ? {} : { image: site.image }),
    ...(site.icon === undefined ? {} : { icon: site.icon }),
    ...(site.theme === undefined ? {} : { theme: site.theme }),
    ...(site.analytics === undefined ? {} : { analytics: site.analytics }),
    password: !!site.password,
  }
}

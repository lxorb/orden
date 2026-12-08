import type { LinkFormat } from '../../link-format/src/api'
import { isRecord } from '../../platform/src/api'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { isHidden } from './names'
import type { Source } from './sources'
import { counted } from './counted'

const SETTINGS = /^(?:[^/]+\/)?\.obsidian\//
export function atVaultTop(sources: readonly Source[]): Source[] {
  if (sources.some((one) => one.path.startsWith('.obsidian/'))) return [...sources]
  const wrapper = sources.map((one) => SETTINGS.exec(one.path)?.[0].slice(0, -'.obsidian/'.length)).find(Boolean)
  if (!wrapper) return [...sources]
  const beside = (path: string) => !path.startsWith(wrapper) && !isHousekeeping(path) && !isHidden(path)
  if (sources.some((one) => beside(one.path))) return [...sources]
  return sources.map((one) => (one.path.startsWith(wrapper) ? { ...one, path: one.path.slice(wrapper.length) } : one))
}
const IN_ICLOUD = /^\.[^/]+\.icloud$/
export function lostInVault(sources: readonly Source[]): string[] {
  const away = sources.filter((one) => {
    const parts = one.path.split('/')
    const name = parts.pop() ?? ''
    return IN_ICLOUD.test(name) && !parts.some((part) => part.startsWith('.'))
  }).length
  if (!away) return []
  return [counted(away, 'file is', 'files are') + ' in iCloud rather than on this Mac']
}
export const obsidianLinks = async (sources: readonly Source[]): Promise<LinkFormat> =>
  linksFromAppJson((await settingsIn(atVaultTop(sources), 'app.json')) ?? {})
export async function vaultMark(sources: readonly Source[]): Promise<string | null> {
  const vault = atVaultTop(sources)
  if (!vault.some((one) => one.path.startsWith('.obsidian/'))) return null
  const templates = await settingsIn(vault, 'templates.json')
  const folder = isRecord(templates) ? templates.folder : undefined
  return JSON.stringify({ folder })
}
const settingsIn = async (vault: readonly Source[], name: string): Promise<unknown> =>
  vault
    .find((one) => one.path === `.obsidian/${name}`)
    ?.text()
    .then((words) => JSON.parse(words) as unknown)
    .catch(() => null)
export function linksFromAppJson(said: unknown): LinkFormat {
  const app = said !== null && typeof said === 'object' ? (said as Record<string, unknown>) : {}
  return linkFormatOf(app.useMarkdownLinks, app.newLinkFormat)
}
function linkFormatOf(markdown: unknown, format: unknown): LinkFormat {
  if (markdown !== true) return 'wikilink'
  return format === 'relative' || format === 'absolute' ? format : 'shortest'
}

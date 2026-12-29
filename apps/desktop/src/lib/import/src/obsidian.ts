import type { LinkFormat } from '../../link-format/src/api'
import { asRecord, parsed, quietly } from '../../platform/src/api'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { rowsOf } from '@orden/markdown/links'
import { changedTask } from '@orden/markdown/task-edits'
import { readTask } from '@orden/markdown/task-line'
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
  linksFromAppJson(
    await atVaultTop(sources)
      .find((one) => one.path === '.obsidian/app.json')
      ?.text()
      .then((words) => parsed(words))
      .catch(quietly),
  )
export const dueAsDeadlines = (text: string): string =>
  rowsOf(text)
    .map(({ text: line, code, matter }) => {
      const task = code || matter ? null : readTask(line.trimEnd())
      if (!task?.due || task.start || task.deadline) return line
      const said = line.trimEnd()
      return changedTask(said, { due: null, deadline: task.due }) + line.slice(said.length)
    })
    .join('\n')
export function linksFromAppJson(said: unknown): LinkFormat {
  const app = asRecord(said)
  return linkFormatOf(app.useMarkdownLinks, app.newLinkFormat)
}
function linkFormatOf(markdown: unknown, format: unknown): LinkFormat {
  if (markdown !== true) return 'wikilink'
  return format === 'relative' || format === 'absolute' ? format : 'shortest'
}

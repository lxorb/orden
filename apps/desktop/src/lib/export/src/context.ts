import { attributeText } from '@orden/markdown/html'
import { protection } from '../../protect/src/api'
import type { HtmlOptions } from './render'
import type { Reach } from '@orden/contracts'
import { links, pictureBeside, picturePath, picturesOf, picturesWrittenOut } from '../../link-index/src/api'
import { choices } from '../../modes/src/api'
import { trustsHtmlIn } from '../../sharing/src/api'
import { customSheet, theme } from '../../theme/src/api'
import { assetPath, isNative, reachedAt } from '../../platform/src/api'
import { assetWithin, policyFor } from '../../files-out/src/api'
import { workspace } from '../../workspace/src/api'
import type { RunOptions } from './run'

export interface Target {
  source: string
  name: string
  path: string | null
  trusted: boolean
}
export const frontShut = (): boolean =>
  workspace.active?.kind === 'waiting' || protection.locked(workspace.active?.path)
export function openTarget(): Target {
  if (frontShut()) throw new Error('Protected')
  workspace.wordsNow()
  const note = workspace.active
  return {
    source: note?.doc ?? '',
    name: note?.name ?? 'Untitled.md',
    path: note?.path ?? null,
    trusted: note ? trustsHtmlIn(note.note) : true,
  }
}
export function openOut() {
  const target = openTarget()
  return {
    text: target.source,
    name: target.name,
    path: target.path,
    root: workspace.rootHolding(target.path),
    shared: workspace.active?.note.shared ?? null,
    trusted: target.trusted,
  }
}
type Appearance = typeof choices.exportAppearance
async function look(appearance: Appearance): Promise<Pick<HtmlOptions, 'scheme' | 'accent' | 'css'>> {
  const chosen = { accent: theme.accent }
  if (appearance !== 'app') return { ...chosen, scheme: appearance }
  const sheets = await Promise.all([
    theme.active.seeThrough === true ? '' : theme.wornSheet().catch(() => ''),
    isNative ? customSheet().catch(() => '') : '',
  ])
  return { ...chosen, scheme: theme.current, css: sheets.filter((css) => css.trim()).join('\n') }
}
export async function renderOptions(
  target: Target,
  reach: Reach,
  page = choices.page,
  appearance: Appearance = choices.exportAppearance,
): Promise<RunOptions> {
  await links.spaceRead(target.path)
  const within = assetWithin(reach)
  return {
    page,
    policy: policyFor(reach),
    resolveImage: (src: string) => {
      const read = attributeText(src)
      return within(assetPath(read) === null ? (picturePath(read, target.path, target.source) ?? src) : read)
    },
    pictures: picturesOf(target.path, target.source, pictureBeside(target.path), true),
    picturesWritten: (source: string) => picturesWrittenOut(source, target.path),
    readNote: async (name: string) => {
      const found = await links.embedNote(name, target.path)
      return found?.path !== undefined && (await reachedAt(reach, found.path)) !== null ? found : null
    },
    link: (link) => links.relativeTarget(link, target.path),
    escapeHtml: !target.trusted,
    ...(await look(appearance)),
  }
}

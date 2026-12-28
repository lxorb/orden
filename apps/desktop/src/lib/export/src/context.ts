import { diskName } from '@orden/markdown/disk-names'
import { attributeText } from '@orden/markdown/html'
import { protection } from '../../protect/src/api'
import type { Reach } from '@orden/contracts'
import { links, orHere, pictureBeside, picturePath, picturesOf, picturesWrittenOut } from '../../link-index/src/api'
import { choices } from '../../modes/src/api'
import { trustsHtmlIn } from '../../sharing/src/api'
import { theme } from '../../theme/src/api'
import { assetPath, reachedAt } from '../../platform/src/api'
import { assetWithin, policyFor } from '../../files-out/src/api'
import { workspace } from '../../workspace/src/api'
import type { TabKind } from '../../tab-kinds/src/api'
import type { RunOptions } from './run'

export interface Target {
  source: string
  name: string
  path: string | null
  trusted: boolean
}
export const frontShut = (): boolean =>
  workspace.active?.kind === 'waiting' || protection.locked(workspace.active?.path)
export interface OpenTarget extends Target {
  kind: TabKind
  text: string
  root: string | null
  shared: string | null
}
export function openTarget(): OpenTarget {
  if (frontShut()) throw new Error('Protected')
  workspace.wordsNow()
  const tab = workspace.active
  const source = tab?.doc ?? ''
  const path = tab?.path ?? null
  return {
    kind: tab?.kind ?? 'note',
    source,
    text: source,
    name: tab?.name ?? 'Untitled.md',
    path,
    root: workspace.rootAround(path),
    shared: tab?.note.shared ?? null,
    trusted: tab ? trustsHtmlIn(tab.note) : true,
  }
}
export async function renderOptions(
  target: Target,
  reach: Reach,
  page = choices.page,
  appearance = choices.exportAppearance,
): Promise<RunOptions> {
  const from = orHere(target.path)
  await links.spaceRead(from)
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
      const found = await links.embedNote(name, from)
      return found?.path !== undefined && (await reachedAt(reach, found.path)) !== null ? found : null
    },
    link: (link) => {
      const found = links.relativeTarget(link, from)
      const steps = found?.split('/').map((step) => (step === '..' ? step : diskName(step)))
      return steps?.join('/') ?? null
    },
    escapeHtml: !target.trusted,
    ...(await theme.pageLook(appearance)),
    printed: await theme.pageLook(appearance, 'light'),
  }
}

import { paletteKind, searching } from '@orden/contracts'
import { joinPath } from '../../platform/src/api'
import type { SchemeChoice } from '../../theme/src/api'
import { asks } from '../../ui-kit/src/api'
import { ran } from '../../usage/src/api'
import { howFor, linkAsk, type Press, tabAsk, workspace } from '../../workspace/src/api'
import type { Row } from './kinds'

export interface Look {
  id: string
  scheme: SchemeChoice
  accent: string
}
export function lookOf(row: Row | undefined, kept: Look): Look | null {
  if (row?.kind !== 'command' || row.command.disabled) return null
  const [, part, value] = /^(theme|scheme|accent):(.+)$/.exec(row.command.id) ?? []
  return part ? { ...kept, [part === 'theme' ? 'id' : part]: value } : null
}
export type Chosen = 'close' | 'stay' | 'nothing'
export function choose(row: Row, press: Press | undefined, term: string, goto?: (line: number) => void): Chosen {
  const link = press ? linkAsk(press) : 'plain'
  const ask = press ? tabAsk(press) : 'plain'
  const how = howFor(ask)
  const openFile = (path: string) =>
    void (link === 'aside' ? workspace.openAside(path) : workspace.openEntry(path, how))
  const openPage = (url: string) => {
    const opened = workspace.openPage(url, ask)
    if (opened) paletteKind('visits').opened(opened, term, url)
  }
  asks()
  switch (row.kind) {
    case 'command':
      if (row.command.disabled) return 'nothing'
      ran(row.command.id, 'palette')
      row.command.run()
      break
    case 'setting':
      if (row.setting.press) {
        row.setting.press()
        return 'stay'
      }
      paletteKind('settings').show(row.setting.section, row.setting.row ? row.label : null)
      break
    case 'note':
      openFile(row.path)
      break
    case 'tab':
      if (link !== 'plain' && row.tab.path) openFile(row.tab.path)
      else if (ask !== 'plain' && row.tab.url) openPage(row.tab.url)
      else workspace.openHere(row.tab.id, how)
      break
    case 'page':
    case 'address':
      openPage(row.url)
      break
    case 'bookmark': {
      const { kind, path, text, view } = row.mark
      if (kind === 'heading') void workspace.openAtHeading(path, text, how)
      else if (kind === 'block') void workspace.openAtBlock(path, how)
      else if (kind === 'search') searching()?.show(text)
      else if (kind === 'graph') {
        workspace.graphSettings.take(view)
        workspace.openGraph()
      } else if (row.path) workspace.revealFolder(row.path)
      break
    }
    case 'make': {
      const root = workspace.activeSpace?.root
      const { folder, name } = row.make
      if (root) void workspace.createNote(folder ? joinPath(root, folder) : root, name)
      break
    }
    case 'place':
      goto?.(row.line)
      break
    case 'host':
      paletteKind('hosts').open(row.host.id)
      break
    case 'group':
      paletteKind('hosts').openAll(row.hosts.map((host) => host.id))
      break
    case 'connect':
      paletteKind('hosts').connect(row.wanted)
      break
  }
  return 'close'
}

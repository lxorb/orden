import { dialog } from 'electron'
import type { BrowserWindow, OpenDialogOptions, SaveDialogOptions } from 'electron'
import { normalize } from 'node:path'
import type { Pick } from './wire'

type OpenProperty = NonNullable<OpenDialogOptions['properties']>[number]
const MAC = process.platform === 'darwin'
export function saveOptions(pick: Pick): SaveDialogOptions {
  return {
    ...(pick.title === undefined ? {} : { title: pick.title }),
    ...(pick.defaultPath === undefined ? {} : { defaultPath: normalize(pick.defaultPath) }),
    ...(pick.filters.length ? { filters: pick.filters } : {}),
    properties: ['showOverwriteConfirmation', ...(pick.createDirectories ? (['createDirectory'] as const) : [])],
  }
}
export function openOptions(pick: Pick): OpenDialogOptions {
  const folder = pick.picking === 'folder' || pick.picking === 'folders'
  const many = pick.picking === 'files' || pick.picking === 'folders'
  const properties: OpenProperty[] = [folder ? 'openDirectory' : 'openFile']
  if (many) properties.push('multiSelections')
  if (pick.createDirectories) properties.push('createDirectory')
  return {
    ...(pick.title === undefined ? {} : { title: pick.title }),
    ...(pick.defaultPath === undefined ? {} : { defaultPath: normalize(pick.defaultPath) }),
    ...(pick.filters.length && !folder ? { filters: pick.filters } : {}),
    properties,
  }
}
export async function picked(win: BrowserWindow | undefined, pick: Pick): Promise<string[] | null> {
  const over = win && (win.isVisible() || MAC) ? win : undefined
  if (pick.picking === 'save') {
    const options = saveOptions(pick)
    const said = await (over ? dialog.showSaveDialog(over, options) : dialog.showSaveDialog(options))
    return said.canceled || !said.filePath ? null : [said.filePath]
  }
  const options = openOptions(pick)
  const said = await (over ? dialog.showOpenDialog(over, options) : dialog.showOpenDialog(options))
  return said.canceled || !said.filePaths.length ? null : said.filePaths
}

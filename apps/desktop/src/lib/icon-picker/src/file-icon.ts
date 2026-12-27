import { frontMatterEdits } from '@orden/markdown/front-matter'
import { isChatTarget, isPlaneTarget, isTermTarget, isWebTarget } from '@orden/markdown/links'
import { oneEdit, type TextEdit } from '@orden/markdown/edits'
import { folderOfNote } from '../../tree/src/api'
import { ICON_COLOUR_KEY, ICON_KEY, readTint, message } from '../../ui-kit/src/api'
import { changeOf } from '@orden/scan/search/replace'
import { onceLoaded, sayNotice, pressLoaded } from '@orden/contracts'
import { isMarkdownPath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

const webFiles = onceLoaded(() => import('@orden/scan/shortcut'))
const chatFiles = onceLoaded(() => import('@orden/chats'))
const termFiles = onceLoaded(() => import('@orden/online/term'))
const planeFiles = onceLoaded(() => import('@orden/markdown/canvas'))
export async function setFileIcon(path: string, value: string | null, tint: string | null = null): Promise<void> {
  const colour = value === null ? null : readTint(tint)
  if (isMarkdownPath(path)) {
    const folder = folderOfNote(workspace.spaces, path)
    if (folder) workspace.setFolderIcon(folder, null)
    workspace.itemMeta.set(path, { [ICON_KEY]: value, [ICON_COLOUR_KEY]: colour })
  }
  const before = await workspace.noteText(path)
  const edit = before === null ? null : await iconEdit(path, before, value, colour)
  if (before === null || !edit) return
  try {
    await workspace.replaceInNotes([changeOf(path, before, [edit])], { anyFile: true })
  } catch (error) {
    sayNotice(message(error, 'That icon could not be written.'))
  }
}
async function iconEdit(
  path: string,
  before: string,
  icon: string | null,
  colour: string | null,
): Promise<TextEdit | null> {
  if (isMarkdownPath(path)) {
    return frontMatterEdits(before, [
      [ICON_KEY, null],
      [ICON_COLOUR_KEY, null],
    ])
  }
  if (isWebTarget(path)) {
    const { readWebFile, rewriteShortcut } = await pressLoaded(webFiles)
    const said = /\.webloc$/i.test(path.trim()) ? null : readWebFile(path, before)
    return said && oneEdit(before, rewriteShortcut(said, { chosen: icon, chosenColour: colour }))
  }
  if (isChatTarget(path)) {
    const { chatOf, chatText, withIcon } = await pressLoaded(chatFiles)
    const pointer = chatOf(before)
    return pointer && oneEdit(before, chatText(withIcon(pointer, icon, colour)))
  }
  if (isTermTarget(path)) {
    const { termOf, termText } = await pressLoaded(termFiles)
    const term = termOf(before)
    if (!term) return null
    const plain = { v: term.v, machine: term.machine, session: term.session }
    const worn = icon === null ? plain : { ...plain, icon, ...(colour ? { iconColor: colour } : {}) }
    return oneEdit(before, termText(worn))
  }
  if (!isPlaneTarget(path)) return null
  return (await pressLoaded(planeFiles)).canvasIconEdit(before, icon, colour)
}

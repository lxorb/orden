import { type EditorView, later, typedOver } from '@orden/editor'
import { encodeTarget } from '@orden/markdown/links'
import { stemOf } from '@orden/markdown/shown'
import { imageInto, storing, workspace } from '../../workspace/src/api'
import { viewport } from '../../ui-kit/src/api'
import { chooseFiles, PICTURES } from '../../ui-controls/src/api'

export function canInsertPicture(view?: EditorView): boolean {
  return !!view && !view.state.readOnly && !!workspace.active
}
export function canTakePhoto(view?: EditorView): boolean {
  return viewport.touch && canInsertPicture(view)
}
export const insertPicture = (view: EditorView): Promise<void> => putChosen(view, { accept: PICTURES })
export const takePhoto = (view: EditorView): Promise<void> => putChosen(view, { accept: 'image/*', camera: true })
async function putChosen(view: EditorView, asked: Parameters<typeof chooseFiles>[0]): Promise<void> {
  const tab = workspace.active
  if (!tab) return
  await storing(tab.note, async () => {
    const land = later(view, undefined, true)
    const [file] = await chooseFiles(asked)
    const src = file && (await imageInto(file, tab))
    if (src) land((state) => typedOver(state.selection.main, `![${alt(file.name)}](${encodeTarget(src)})`))
  })
}
function alt(name: string): string {
  return stemOf(name).replace(/[[\]]/g, '')
}

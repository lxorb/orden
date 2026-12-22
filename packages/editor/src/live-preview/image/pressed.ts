import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { imageResolver } from '../../images'
import { type DocView, later } from '../../shared'
import { imageAt } from './markup'
import { repointed } from './widget'

export interface Picture {
  from: number
  to: number
  src: string
  alt: string
  wikilink: boolean
}
export function pictureAt(state: EditorState, pos: number): Picture | null {
  const image = imageAt(state, pos)
  if (!image) return null
  const { from, to, src, alt, wikilink } = image
  return { from, to, src, alt, wikilink: wikilink !== undefined }
}
export function pressedPicture(view: EditorView, target: EventTarget | null): Picture | null {
  const drawn = target instanceof Element ? target.closest('.orden-image-frame') : null
  if (!drawn || drawn.closest('.orden-table') || !view.contentDOM.contains(drawn)) return null
  return pictureAt(view.state, view.posAtDOM(drawn))
}
export const pictureUrl = (state: EditorState, picture: Picture): string =>
  state.facet(imageResolver)(picture.src, picture.wikilink)
export function showPicture(view: EditorView, picture: Picture) {
  void import('./lightbox').then((one) => one.openLightbox(pictureUrl(view.state, picture), picture.alt, view))
}
export const drawnPicture = (target: EventTarget | null): HTMLImageElement | null =>
  target instanceof Element
    ? (target.closest('.orden-image-frame')?.querySelector<HTMLImageElement>('img.orden-image') ?? null)
    : null
export function pictureReplacer(view: DocView, picture: Picture): (src: string) => boolean {
  const land = later(view)
  return (src) =>
    land((state, placed) => {
      const image = imageAt(state, placed(picture.from))
      return state.readOnly || image?.src !== picture.src ? null : repointed(state, image, src)
    })
}
export const deletePicture =
  (picture: Picture): StateCommand =>
  ({ state, dispatch }) => {
    const still = pictureAt(state, picture.from)
    if (state.readOnly || still?.to !== picture.to) return false
    dispatch(
      state.update({
        changes: { from: picture.from, to: picture.to },
        selection: EditorSelection.cursor(picture.from),
        userEvent: 'delete.image',
      }),
    )
    return true
  }

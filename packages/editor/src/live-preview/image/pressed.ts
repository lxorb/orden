import { pressLoaded } from '@orden/contracts'
import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { imageResolver } from '../../images'
import type { DocView } from '../../shared'
import { later } from '../../writing'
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
  void pressLoaded(() => import('./lightbox')).then((one) =>
    one.openLightbox(pictureUrl(view.state, picture), picture.alt, view),
  )
}
export const drawnPicture = (target: EventTarget | null): HTMLImageElement | null =>
  target instanceof Element
    ? (target.closest('.orden-image-frame')?.querySelector<HTMLImageElement>('img.orden-image') ?? null)
    : null
export function pictureReplacer(view: DocView, picture: Picture): (src: string) => boolean {
  const land = later(view, EditorSelection.cursor(picture.from))
  return (src) => {
    let replaced = false
    land((state) => {
      const image = imageAt(state, state.selection.main.from)
      replaced = !state.readOnly && image?.src === picture.src
      return replaced && image ? repointed(state, image, src) : null
    })
    return replaced
  }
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

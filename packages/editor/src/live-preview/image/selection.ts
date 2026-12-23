import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state'
import type { Command } from '@codemirror/view'
import { besides, type BindingSpec } from '../../shortcuts'
import { openParagraphBelow } from '../../tail'
import { noReveal, overlaps } from '../reveal'
import { imageAt, imageEndingAt, type ImageSpan, sourceCaret } from './markup'

const inside = (pos: number, from: number, to: number) => pos > from && pos < to
export function imageRevealed(state: EditorState, from: number, to: number): boolean {
  if (state.facet(noReveal)) return overlaps(state, from + 1, to - 1)
  return state.selection.ranges.some((range) => inside(range.from, from, to) || inside(range.to, from, to))
}
export function selectedImage(state: EditorState): ImageSpan | null {
  const range = state.selection.main
  if (range.empty) return null
  const image = imageAt(state, range.from)
  return image?.to === range.to ? image : null
}
export const selectionOver = (image: ImageSpan) => EditorSelection.range(image.from, image.to)
export const selectImageBehind: StateCommand = ({ state, dispatch }) => {
  const range = state.selection.main
  if (!range.empty) return false
  const image = imageEndingAt(state, range.head)
  if (!image || imageRevealed(state, image.from, image.to)) return false
  dispatch(state.update({ selection: selectionOver(image), userEvent: 'select.image' }))
  return true
}
export const selectImageAhead: StateCommand = ({ state, dispatch }) => {
  const range = state.selection.main
  if (!range.empty) return false
  const image = imageAt(state, range.head)
  if (!image || imageRevealed(state, image.from, image.to)) return false
  dispatch(state.update({ selection: selectionOver(image), userEvent: 'select.image' }))
  return true
}
export const editSelectedImage: StateCommand = ({ state, dispatch }) => {
  const image = selectedImage(state)
  if (!image) return false
  dispatch(
    state.update({
      selection: EditorSelection.cursor(sourceCaret(state, image)),
      scrollIntoView: true,
      userEvent: 'select',
    }),
  )
  return true
}
export const leaveSelectedImage: StateCommand = ({ state, dispatch }) => {
  const image = selectedImage(state)
  if (!image) return false
  dispatch(state.update({ selection: EditorSelection.cursor(image.to), userEvent: 'select' }))
  return true
}
const stepOff =
  (forward: boolean): Command =>
  (view) => {
    const image = selectedImage(view.state)
    if (!image) return false
    const start = EditorSelection.cursor(forward ? image.to : image.from)
    const moved = view.moveVertically(start, forward)
    if (forward && moved.head === start.head && openParagraphBelow(view)) return true
    view.dispatch({
      selection: EditorSelection.create([moved.head === start.head ? start : moved]),
      scrollIntoView: true,
      userEvent: 'select',
    })
    return true
  }
export const imageBindings: BindingSpec[] = [
  besides('image.select-behind', 'Select the picture behind', 'Backspace', selectImageBehind),
  besides('image.select-ahead', 'Select the picture ahead', 'Delete', selectImageAhead),
  besides('image.edit', 'Edit the picture’s markdown', 'Enter', editSelectedImage),
  besides('image.leave', 'Leave the selected picture', 'Escape', leaveSelectedImage),
  besides('image.step-up', 'Step off the picture upwards', 'ArrowUp', stepOff(false)),
  besides('image.step-down', 'Step off the picture downwards', 'ArrowDown', stepOff(true)),
]

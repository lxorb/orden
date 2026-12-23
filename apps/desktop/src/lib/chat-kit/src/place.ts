import { type Box, keptIn, type Size } from '../../ui-kit/src/api'

const GAP = 6
export function placeNear(at: Box, size: Size, room: Box, end = false): { left: number; top: number } {
  const below = at.bottom + GAP
  const fits = below + size.height <= room.bottom
  const { x, y } = keptIn(room, end ? at.right - size.width : at.left, fits ? below : at.top - GAP - size.height, size)
  return { left: x, top: y }
}

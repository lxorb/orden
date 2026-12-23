const AT_BOTTOM = 4
const GLIDE_SCREENS = 3
export function bottomOf(box: { clientHeight: number; scrollHeight: number }): number {
  return box.scrollHeight - box.clientHeight
}
export function atBottom(box: { scrollTop: number; clientHeight: number; scrollHeight: number }): boolean {
  return box.scrollTop >= bottomOf(box) - AT_BOTTOM
}
export function glides(distance: number, room: number): boolean {
  return distance > 0 && distance <= room * GLIDE_SCREENS
}

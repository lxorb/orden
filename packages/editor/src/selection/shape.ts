export interface SelectionRect {
  left: number
  top: number
  width: number
  height: number
}
export interface SelectionArea extends SelectionRect {
  path: string
}
export interface Screen {
  left: number
  top: number
  ratio: number
}
export function selectionArea(rects: readonly SelectionRect[], screen: Screen): SelectionArea | null {
  const snap = (at: number, origin: number): number =>
    round(Math.round((at + origin) * screen.ratio) / screen.ratio - origin)
  const boxes: { left: number; top: number; right: number; bottom: number }[] = []
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const rect of rects) {
    const box = {
      left: snap(rect.left, screen.left),
      top: snap(rect.top, screen.top),
      right: snap(rect.left + rect.width, screen.left),
      bottom: snap(rect.top + rect.height, screen.top),
    }
    if (box.right <= box.left || box.bottom <= box.top) continue
    boxes.push(box)
    left = Math.min(left, box.left)
    top = Math.min(top, box.top)
    right = Math.max(right, box.right)
    bottom = Math.max(bottom, box.bottom)
  }
  if (!boxes.length) return null
  const x = (at: number): number => round(at - left)
  const y = (at: number): number => round(at - top)
  const path = boxes.map((box) => `M${x(box.left)} ${y(box.top)}H${x(box.right)}V${y(box.bottom)}H${x(box.left)}Z`)
  return { left, top, width: right - left, height: bottom - top, path: path.join('') }
}
const round = (value: number): number => Math.round(value * 1000) / 1000

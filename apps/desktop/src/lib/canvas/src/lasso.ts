export function lassoPath(points: readonly { x: number; y: number }[]): string {
  if (points.length < 2) return ''
  return `M ${points.map((point) => `${Math.round(point.x)} ${Math.round(point.y)}`).join(' L ')} Z`
}

export const SNAP_REACH = 40
export function snapBy(tops: readonly number[], at: number, scale: number, reach = SNAP_REACH): number | null {
  let best: number | null = null
  for (const top of tops) {
    const by = top - at
    if (Math.abs(by) * scale > reach) continue
    if (best === null || Math.abs(by) < Math.abs(best)) best = by
  }
  return best
}

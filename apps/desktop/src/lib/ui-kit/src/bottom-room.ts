const held = new Map<symbol, number>()
export const BOTTOM_ROOM = '--tools-bottom'
export function bottomRoom(): number {
  let most = 0
  for (const one of held.values()) most = Math.max(most, one)
  return most
}
function write() {
  if (typeof document === 'undefined') return
  document.documentElement.style.setProperty(BOTTOM_ROOM, `${String(Math.ceil(bottomRoom()))}px`)
}
export function holdBottom(): { take(height: number): void; leave(): void } {
  const mine = Symbol('bottom')
  return {
    take(height: number) {
      const tall = Number.isFinite(height) && height > 0 ? height : 0
      if ((held.get(mine) ?? 0) === tall && held.has(mine)) return
      held.set(mine, tall)
      write()
    },
    leave() {
      if (!held.delete(mine)) return
      write()
    },
  }
}

export interface EachFrame {
  now(): void
  cancel(): void
}
export function eachFrame(paint: () => void): EachFrame {
  let frame = 0
  let owed = false
  const after = () => {
    frame = 0
    if (!owed) return
    owed = false
    now()
  }
  const now = () => {
    if (frame) {
      owed = true
      return
    }
    paint()
    frame = requestAnimationFrame(after)
  }
  return {
    now,
    cancel: () => {
      cancelAnimationFrame(frame)
      frame = 0
      owed = false
    },
  }
}

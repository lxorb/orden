const QUIET_FRAMES = 8
export function atRest(ms: number, run: () => void): () => void {
  const since = performance.now()
  let quiet = 0
  let frame = 0
  const drawn = () => {
    quiet += 1
    if (quiet >= QUIET_FRAMES && performance.now() - since >= ms) run()
    else frame = requestAnimationFrame(drawn)
  }
  frame = requestAnimationFrame(drawn)
  return () => cancelAnimationFrame(frame)
}
export function arriving<T>(coming: Promise<T>, take: (arrived: T) => void): () => void {
  let awaited = true
  void coming.then((arrived) => {
    if (awaited) take(arrived)
  })
  return () => {
    awaited = false
  }
}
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

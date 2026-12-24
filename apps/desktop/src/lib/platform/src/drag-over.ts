export function untilDragOver(ended: () => void): () => void {
  const over = new AbortController()
  const done = () => {
    if (over.signal.aborted) return
    over.abort()
    ended()
  }
  const moved = (event: PointerEvent) => {
    if (event.buttons === 0) done()
  }
  const { signal } = over
  window.addEventListener('dragend', done, { signal })
  window.addEventListener('drop', done, { signal })
  window.addEventListener('pointerdown', done, { capture: true, signal })
  window.addEventListener('pointermove', moved, { capture: true, signal })
  return done
}

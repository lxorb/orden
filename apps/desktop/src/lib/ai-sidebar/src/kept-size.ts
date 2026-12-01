const KEPT = 'kept-size'
export function keepsSize(node: HTMLElement): () => void {
  let frame = 0
  const sized = new ResizeObserver(() => {
    if (!node.offsetHeight) return
    sized.disconnect()
    frame = requestAnimationFrame(() => node.classList.add(KEPT))
  })
  sized.observe(node)
  return () => {
    sized.disconnect()
    cancelAnimationFrame(frame)
  }
}
export function measureAgain(box: HTMLElement): void {
  const kept = [...box.getElementsByClassName(KEPT)]
  for (const one of kept) one.classList.remove(KEPT)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const one of kept) if (one.isConnected) one.classList.add(KEPT)
    }),
  )
}

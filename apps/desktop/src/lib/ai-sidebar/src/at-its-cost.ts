const REST = 2
export function atItsCost(run: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let owed = false
  let busy = false
  let free = 0
  const go = () => {
    timer = undefined
    owed = false
    busy = true
    const at = performance.now()
    run()
    requestAnimationFrame(() =>
      setTimeout(() => {
        busy = false
        const now = performance.now()
        free = now + (now - at) * REST
        if (owed) soon()
      }),
    )
  }
  const soon = () => {
    owed = true
    if (busy || timer !== undefined) return
    timer = setTimeout(go, Math.max(0, free - performance.now()))
  }
  soon.cancel = () => {
    clearTimeout(timer)
    timer = undefined
    owed = false
  }
  return soon
}

export function wholeRows(list: HTMLElement, _rows?: unknown) {
  const fit = () => {
    list.style.maxHeight = ''
    const room = list.clientHeight
    if (list.scrollHeight <= room) return
    const box = list.getBoundingClientRect()
    const scale = box.height && list.offsetHeight ? box.height / list.offsetHeight : 1
    const padding = parseFloat(getComputedStyle(list).paddingBottom) || 0
    const cut = [...list.children]
      .filter((one) => !one.classList.contains('orden-section'))
      .map((one) => (one.getBoundingClientRect().bottom - box.top) / scale + list.scrollTop + padding)
      .filter((bottom) => bottom <= room)
      .at(-1)
    if (cut !== undefined) list.style.maxHeight = `${cut}px`
  }
  fit()
  window.addEventListener('resize', fit)
  return { update: fit, destroy: () => window.removeEventListener('resize', fit) }
}

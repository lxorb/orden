export function cutAt(
  bottoms: readonly number[],
  headings: readonly boolean[],
  room: number,
  padEnd: number,
): number | null {
  if ((bottoms.at(-1) ?? 0) + padEnd <= room) return null
  const fits = bottoms.filter((bottom, at) => !headings[at] && bottom + padEnd <= room).at(-1)
  return fits === undefined ? null : fits + padEnd
}
export function wholeRows(list: HTMLElement, _rows?: unknown) {
  const fit = () => {
    list.style.maxHeight = ''
    const room = list.clientHeight
    if (list.scrollHeight <= room) return
    const box = list.getBoundingClientRect()
    const scale = box.height && list.offsetHeight ? box.height / list.offsetHeight : 1
    const rows = [...list.children]
    const cut = cutAt(
      rows.map((one) => (one.getBoundingClientRect().bottom - box.top) / scale + list.scrollTop),
      rows.map((one) => one.classList.contains('orden-section')),
      room,
      parseFloat(getComputedStyle(list).paddingBottom) || 0,
    )
    if (cut !== null) list.style.maxHeight = `${cut}px`
  }
  fit()
  window.addEventListener('resize', fit)
  return { update: fit, destroy: () => window.removeEventListener('resize', fit) }
}

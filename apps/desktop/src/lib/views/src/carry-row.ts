export function carryRow(event: PointerEvent, land: (moving: string, target: string, after: boolean) => void) {
  event.preventDefault()
  const own = (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-carries]')
  const up = (end: PointerEvent) => {
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    if (!own || end.type === 'pointercancel') return
    const rows = [...(own.parentElement?.querySelectorAll<HTMLElement>('[data-carries]') ?? [])]
    const to = rows.find((row) => {
      const box = row.getBoundingClientRect()
      return end.clientY >= box.top && end.clientY < box.bottom
    })
    const [moving, target] = [own.dataset.carries, to?.dataset.carries]
    if (!to || moving === undefined || target === undefined || moving === target) return
    land(moving, target, rows.indexOf(to) > rows.indexOf(own))
  }
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

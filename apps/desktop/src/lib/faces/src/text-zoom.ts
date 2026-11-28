const SIZE = 100
let started = false
export function zoomOf(probed: string): number {
  const zoom = Number.parseFloat(probed) / SIZE
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1
}
export function followTextZoom(): void {
  if (started || typeof document === 'undefined' || typeof ResizeObserver !== 'function') return
  started = true
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.textContent = 'M'
  Object.assign(probe.style, {
    position: 'fixed',
    top: `-${String(SIZE * 4)}px`,
    left: '0',
    fontSize: `${String(SIZE)}px`,
    lineHeight: '1',
    visibility: 'hidden',
    pointerEvents: 'none',
  })
  document.body.append(probe)
  const read = () =>
    document.documentElement.style.setProperty('--text-zoom', String(zoomOf(getComputedStyle(probe).fontSize)))
  new ResizeObserver(read).observe(probe)
  read()
}

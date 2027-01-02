export function groundNow(): string | null {
  if (typeof document === 'undefined') return null
  const probe = document.createElement('i')
  probe.style.background = 'var(--bg)'
  document.body.append(probe)
  const parts = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(probe).backgroundColor)
  probe.remove()
  const two = (one: string) => Number(one).toString(16).padStart(2, '0')
  return parts ? `#${parts.slice(1, 4).map(two).join('')}` : null
}

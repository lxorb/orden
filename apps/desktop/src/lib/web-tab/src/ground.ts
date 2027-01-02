import { idle, invoke } from '../../platform/src/api'

function hexOf(colour: string): string | null {
  const parts = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(colour)
  if (!parts) return null
  return `#${parts
    .slice(1, 4)
    .map((one) => Number(one).toString(16).padStart(2, '0'))
    .join('')}`
}
let ground: string | null = null
export function groundNow(): string | null {
  if (typeof document === 'undefined') return null
  try {
    const probe = document.createElement('i')
    probe.style.background = 'var(--bg)'
    document.body.append(probe)
    const said = hexOf(getComputedStyle(probe).backgroundColor)
    probe.remove()
    ground = said ?? ground
    return said
  } catch {
    return null
  }
}
export function watchGround(): void {
  if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return
  let asked = false
  const looked = () => {
    asked = false
    const was = ground
    const now = groundNow()
    if (now && now !== was) void invoke('web_ground', { ground: now }).catch(() => undefined)
  }
  const watching = new MutationObserver(() => {
    if (asked) return
    asked = true
    void idle().then(looked)
  })
  for (const one of [document.documentElement, document.body]) watching.observe(one, { attributes: true })
}

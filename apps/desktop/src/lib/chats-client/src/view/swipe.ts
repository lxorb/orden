import { atBackEdge, turnOf } from '../../../ui-kit/src/api'

const MOST = 80
const SLOP = 12
export interface Swiping {
  id: string
  top: number
  far: number
}
export function pulledBy(across: number, down: number, going: boolean): number | null {
  if (!going && Math.abs(down) > SLOP && Math.abs(down) > Math.abs(across)) return null
  if (!going && across < SLOP) return 0
  return Math.max(0, Math.min(MOST, across))
}
export const replies = (across: number, down: number) => turnOf(across, down) === -1
export function swipeReply(
  node: HTMLElement,
  heard: { moved: (swiping: Swiping | null) => void; reply: (id: string) => void },
): { destroy: () => void } {
  let row: HTMLElement | null = null
  let from = { x: 0, y: 0 }
  let going = false
  let last = { x: 0, y: 0 }
  const start = (event: TouchEvent) => {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    const target = event.target instanceof Element ? event.target : null
    const found = target?.closest('input, textarea, [contenteditable], [data-no-swipe]')
      ? null
      : target?.closest('[data-message]')
    row = touch && found instanceof HTMLElement ? found : null
    if (!touch || !row || atBackEdge(touch.clientX)) {
      row = null
      return
    }
    from = { x: touch.clientX, y: touch.clientY }
    last = { x: 0, y: 0 }
    going = false
  }
  const move = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!row || !touch) return
    last = { x: touch.clientX - from.x, y: touch.clientY - from.y }
    const by = pulledBy(last.x, last.y, going)
    if (by === null) {
      row = null
      return
    }
    if (!going && by === 0) return
    going = true
    row.style.translate = `${String(by)}px 0`
    const id = row.dataset.message
    const top = (row.parentElement?.offsetTop ?? 0) + row.offsetHeight / 2
    if (id) heard.moved({ id, top, far: Math.min(1, by / (MOST * 0.7)) })
  }
  const letGo = (answered: boolean) => {
    if (!row) return
    const id = row.dataset.message
    const reply = answered && going && replies(last.x, last.y)
    row.style.translate = ''
    row = null
    going = false
    heard.moved(null)
    if (reply && id) heard.reply(id)
  }
  const end = () => letGo(true)
  const cancel = () => letGo(false)
  node.addEventListener('touchstart', start, { passive: true })
  node.addEventListener('touchmove', move, { passive: true })
  node.addEventListener('touchend', end)
  node.addEventListener('touchcancel', cancel)
  return {
    destroy() {
      node.removeEventListener('touchstart', start)
      node.removeEventListener('touchmove', move)
      node.removeEventListener('touchend', end)
      node.removeEventListener('touchcancel', cancel)
    },
  }
}

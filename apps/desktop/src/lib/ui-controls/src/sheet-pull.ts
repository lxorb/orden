import { dur } from '../../platform/src/api'
import { asThrown, caught, follows } from '../../ui-kit/src/api'

const TWITCH = 12
const SHARE = 0.25
const THUMB = 120
const FLICK = 0.5
const HEAD = 64
const SETTLE = 220
const PULLS = 'data-pulls-away'
export function putsAway(pulled: number, height: number, speed: number): boolean {
  if (pulled <= TWITCH) return false
  if (speed >= FLICK) return true
  return pulled >= Math.min(height * SHARE, THUMB)
}
export function pullsAway(node: HTMLElement, close: (() => void) | null) {
  let closing = close
  let settled: ReturnType<typeof setTimeout> | undefined
  const finger = follows(node, {
    takes(event, touch) {
      const target = event.target instanceof Element ? event.target : null
      if (!closing || target?.closest('button, a, input, textarea, select')) return null
      if (target && target.closest(`[${PULLS}]`) !== node) return null
      if (touch.clientY - node.getBoundingClientRect().top > HEAD) return null
      let pulled = 0
      const settle = (away: boolean, speed = 0) => {
        const left = away ? node.offsetHeight - pulled : pulled
        const ms = dur(asThrown(SETTLE, left, away ? speed : -speed))
        node.style.transition = `translate ${ms}ms cubic-bezier(0.32, 0.72, 0, 1)`
        node.style.translate = away ? `0 ${node.offsetHeight}px` : ''
        settled = setTimeout(() => {
          node.style.transition = ''
          if (away) closing?.()
        }, ms)
      }
      return () => {
        clearTimeout(settled)
        const { y: from } = caught(node, () => {
          node.style.transition = 'none'
          node.style.translate = ''
        })
        return {
          move(_dx, dy) {
            pulled = Math.max(0, from + dy)
            node.style.translate = `0 ${pulled}px`
          },
          drop: ({ y }) => settle(putsAway(pulled, node.offsetHeight, y), y),
          undone: () => settle(false),
        }
      }
    },
  })
  node.setAttribute(PULLS, '')
  return {
    update(next: (() => void) | null) {
      closing = next
    },
    destroy: finger.destroy,
  }
}

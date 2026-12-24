import { type Feel, resting, SHARE, spring, step } from '../../springs/src/api'
import { between, frameOutline, type Point } from './sun-shape'

const GROWING: Feel = { response: 0.62, damping: 0.94 }
const SVG = 'http://www.w3.org/2000/svg'
const EDGE_GONE = 0.85
const GHOST_GONE = 0.7
const EDGE_LOOK = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:30;overflow:visible'
const OURS = ['transform', 'transform-origin', 'clip-path', 'pointer-events', 'will-change', 'background']

function boundsOf(points: readonly Point[]) {
  const reach = (side: 0 | 1, sign: 1 | -1) =>
    points.reduce((most, point) => Math.max(most, sign * point[side]), -Infinity)
  const [left, top] = [-reach(0, -1), -reach(1, -1)]
  return { left, top, width: Math.max(1, reach(0, 1) - left), height: Math.max(1, reach(1, 1) - top) }
}
const pathOf = (points: readonly Point[]): string =>
  `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`

function edgeOver(accent: string) {
  const layer = document.createElementNS(SVG, 'svg')
  layer.setAttribute('aria-hidden', 'true')
  layer.style.cssText = EDGE_LOOK
  const edge = document.createElementNS(SVG, 'path')
  edge.setAttribute('fill', 'none')
  edge.setAttribute('stroke-width', '1')
  edge.style.stroke = accent
  edge.dataset.covers = ''
  layer.append(edge)
  document.body.append(layer)
  return { layer, edge }
}
function ghostOf(here: HTMLElement, pane: HTMLElement): HTMLElement {
  const ghost = here.cloneNode(true) as HTMLElement
  ghost.querySelector('.picked')?.remove()
  ghost.removeAttribute('data-new-here')
  ghost.setAttribute('inert', '')
  ghost.setAttribute('aria-hidden', 'true')
  const room = pane.getBoundingClientRect()
  const box = here.getBoundingClientRect()
  ghost.style.cssText = `position:absolute;left:${box.left - room.left}px;top:${box.top - room.top}px;width:${box.width}px;height:${box.height}px;pointer-events:none;margin:0`
  return ghost
}

export function growth(card: HTMLElement, here: HTMLElement, outline: readonly Point[], quarter: number): () => void {
  const pane = card.parentElement ?? card
  const ghost = ghostOf(here, pane)
  const look = getComputedStyle(here)
  const accent = look.getPropertyValue('--accent').trim() || 'currentColor'
  const ground = look.backgroundColor
  const target = frameOutline(quarter, outline.length / 4)
  return () => {
    const box = card.getBoundingClientRect()
    const { layer, edge } = edgeOver(accent)
    const draw = (grown: number) => {
      const points = outline.map((from, index) => {
        const [u, v] = target[index] ?? [0, 0]
        return between(from, [box.left + u * box.width, box.top + v * box.height], grown)
      })
      const area = boundsOf(points)
      const scale = Math.max(area.width / box.width, area.height / box.height)
      const left = area.left + area.width / 2 - (box.width * scale) / 2
      const top = area.top + area.height / 2 - (box.height * scale) / 2
      const inside = points.map(([x, y]): Point => [(x - left) / scale, (y - top) / scale])
      card.style.transform = `translate(${(left - box.left).toFixed(2)}px, ${(top - box.top).toFixed(2)}px) scale(${scale.toFixed(4)})`
      card.style.clipPath = `path('${pathOf(inside)}')`
      edge.setAttribute('d', pathOf(points))
      edge.style.opacity = String(Math.max(0, 1 - grown / EDGE_GONE))
      if (grown >= EDGE_GONE) edge.remove()
      ghost.style.opacity = String(Math.max(0, 1 - grown / GHOST_GONE))
    }
    pane.insertBefore(ghost, card)
    card.style.transformOrigin = '0 0'
    card.style.background = ground
    card.style.pointerEvents = 'none'
    card.style.willChange = 'transform, clip-path'
    const progress = { ...spring(0, SHARE), to: 1 }
    let last = performance.now()
    const frame = (now: number) => {
      step(progress, Math.max(0, (now - last) / 1000), GROWING)
      last = now
      draw(progress.at)
      if (card.isConnected && !resting(progress)) {
        requestAnimationFrame(frame)
        return
      }
      for (const one of OURS) card.style.removeProperty(one)
      layer.remove()
      ghost.remove()
    }
    draw(0)
    requestAnimationFrame(frame)
  }
}

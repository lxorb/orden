import { land, resting, SHARE, spring, step } from '../../springs/src/api'
import { boxOnScreen, type Camera } from './camera'
import type { Box, Size } from './layout'

export interface Pose extends Box {
  tab: number
  alpha: number
}
const PLACES = ['x', 'y', 'w', 'h'] as const
const KEYS = [...PLACES, 'tab', 'alpha'] as const
const TAB_RADIUS = 8
const SHADOW_ROOM = 24
const FINEST_PIXEL = 0.1
export const FINEST_SHARE = 0.0004
export class Flight {
  private readonly springs
  constructor({ x, y, w, h, tab, alpha }: Pose) {
    this.springs = {
      x: spring(x),
      y: spring(y),
      w: spring(w),
      h: spring(h),
      tab: spring(tab, SHARE),
      alpha: spring(alpha, SHARE),
    }
  }
  aim(to: Pose, zoom = 1) {
    for (const key of KEYS) this.springs[key].to = to[key]
    for (const key of PLACES) this.springs[key].rest = FINEST_PIXEL / Math.max(zoom, 0.01)
  }
  hold({ x, y, w, h }: Box) {
    this.aim({ x, y, w, h, tab: 0, alpha: 1 })
    land(this.springs.x)
    land(this.springs.y)
  }
  land() {
    for (const key of KEYS) land(this.springs[key])
  }
  step(seconds: number): boolean {
    for (const key of KEYS) step(this.springs[key], seconds)
    return KEYS.every((key) => resting(this.springs[key]))
  }
  get pose(): Pose {
    const { x, y, w, h, tab, alpha } = this.springs
    return { x: x.at, y: y.at, w: w.at, h: h.at, tab: tab.at, alpha: alpha.at }
  }
}
const clamp = (value: number) => Math.min(1, Math.max(0, value))
export function drawn(pose: Pose, slot: Size, corner: number, camera: Camera) {
  const { x, y, w, h } = boxOnScreen(camera, { ...pose, w: Math.max(pose.w, 1), h: Math.max(pose.h, 1) })
  const [sx, sy] = [w / slot.w, h / slot.h]
  const tab = clamp(pose.tab)
  const radius = (corner + (TAB_RADIUS - corner) * tab) * camera.zoom
  const asTab = clamp((tab - 0.35) / 0.55)
  return {
    window: {
      transform: `translate(${x}px, ${y}px) scale(${sx}, ${sy})`,
      borderRadius: `${radius / sx}px / ${radius / sy}px`,
      opacity: String(clamp(pose.alpha)),
    },
    face: { opacity: String(1 - asTab) },
    chip: { opacity: String(asTab), width: `${w}px`, height: `${h}px`, transform: `scale(${1 / sx}, ${1 / sy})` },
  }
}
export type Corners = readonly [number, number, number, number]
export interface Laid {
  box: Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>
  head: number
  corners: Corners
}
export function paneDrawn(
  pose: Pose,
  camera: Camera,
  { box, head, corners }: Laid,
  corner: number,
  open: number,
  cut = 0,
) {
  const { x, y, w, h } = boxOnScreen(camera, pose)
  const scale = Math.max(w, 1) / Math.max(box.width, 1)
  const out = clamp(open)
  const below = Math.max(0, Math.max(box.height - head, 1) - Math.max(h, 1) / scale)
  const room = SHADOW_ROOM * (1 - out)
  const from = cut > 0 ? head + cut / scale : head * out - room
  const round = corners.map((one) => `${one + (corner / scale - one) * out + room}px`).join(' ')
  return {
    transform: `translate(${x - box.x}px, ${y - box.y - scale * head}px) scale(${scale})`,
    clipPath: `inset(${from}px ${-room}px ${below - room}px round ${round})`,
    opacity: String(clamp(pose.alpha)),
  }
}

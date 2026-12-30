export interface Window {
  notes: boolean
  writing: boolean
  bars: boolean
  left: boolean
  right: boolean
}
export interface Stop {
  at?: string
  marks?: string
  of: (now: Window) => boolean
  does: 'read' | 'press' | 'write'
  text: readonly string[]
}
const SUN = '[data-new-here]'
const shut = (side: 'left' | 'right') => `[data-side-toggle="${side}"][aria-pressed="false"]`
const open = (side: string) => `[data-sidebar]${side}:not([inert] *)`
const NOTE = '[data-pane] [data-kept]:not([hidden]):has(.cm-content)'
export const STOPS: readonly [Stop, ...Stop[]] = [
  { at: `${SUN} .quarter`, of: () => true, does: 'read', text: ['Orden has a lot of note types.'] },
  {
    of: (now) => now.notes && !now.writing,
    at: `${SUN} [data-line="notes"] .shape`,
    marks: `${SUN} :is([data-line="notes"] .quarter:not(.open), [data-line="notes"]:has(.open) [data-kind="note"] .shape)`,
    does: 'press',
    text: ['To start off, knowing about this one is enough'],
  },
  {
    at: NOTE,
    of: (now) => now.writing,
    does: 'write',
    text: ['Awesome!', "Why not write a short sentence about a thought, idea or simply how you're feeling?"],
  },
  {
    at: NOTE,
    of: (now) => now.writing,
    does: 'read',
    text: [
      'Writing about stuff that wanders in your mind can make your life a lot more organized and helps you to focus on what actually matters.',
    ],
  },
  {
    at: shut('left'),
    of: (now) => now.bars && !now.left,
    does: 'press',
    text: ["Once you've written about a few things, you can find your notes right here"],
  },
  {
    at: open(':not(.right)'),
    of: (now) => now.bars && now.left,
    does: 'read',
    text: ['This is where your notes will live.'],
  },
  { at: shut('right'), of: (now) => now.bars && !now.right, does: 'press', text: ['Oh, and one last thing'] },
  {
    at: open('.right'),
    of: (now) => now.bars && now.right,
    does: 'read',
    text: ["Need more tools? You'll find them here, no matter what space you're in."],
  },
  {
    of: () => true,
    does: 'read',
    text: [
      "That's it! Now, start writing down your inner chaos.",
      "Orden gets new updates every week. If you encounter any bugs, let us know and we'll fix them as soon as possible. Promised :)",
    ],
  },
]
export function stopAfter(at: number, now: Window): number {
  const next = STOPS.findIndex((stop, index) => index > at && stop.of(now))
  return next < 0 ? STOPS.length : next
}
export interface Walk {
  at: number
  to: number | null
  since: number
}
export const PATIENCE = 8000
export function walked({ at, to, since }: Walk, now: Window, drawn: (stop: Stop) => boolean, time: number): Walk {
  if (to !== null && STOPS[to]?.of(now) === false) to = null
  if (to === null && STOPS[at]?.does === 'press' && STOPS[at + 1]?.of(now)) to = at + 1
  if (to === null) return { at, to, since: time }
  const stop = STOPS[to]
  if (!stop || drawn(stop)) return { at: to, to: null, since: time }
  return time - since > PATIENCE ? { at: stopAfter(to, now), to: null, since: time } : { at, to, since }
}
export interface Size {
  width: number
  height: number
}
export interface Box extends Size {
  x: number
  y: number
}
export function shownBox(found: Iterable<Element>, room: Size): Box | null {
  const boxes = [...found]
    .map((one) => one.getBoundingClientRect())
    .filter((one) => one.width >= 1 && one.height >= 1)
    .filter((one) => one.right > 0 && one.bottom > 0 && one.left < room.width && one.top < room.height)
  if (!boxes.length) return null
  let [x, y, right, bottom] = [room.width, room.height, 0, 0]
  for (const one of boxes) {
    x = Math.min(x, Math.max(0, one.left))
    y = Math.min(y, Math.max(0, one.top))
    right = Math.max(right, Math.min(room.width, one.right))
    bottom = Math.max(bottom, Math.min(room.height, one.bottom))
  }
  return { x, y, width: right - x, height: bottom - y }
}
export type Side = 'below' | 'right' | 'left' | 'above' | 'within'
export const EDGE = 16
const within = (least: number, wanted: number, most: number) => Math.max(least, Math.min(wanted, most))
export function placeCard(target: Box | null, card: Size, room: Size, gap: number) {
  if (!target)
    return { side: 'within' as Side, left: (room.width - card.width) / 2, top: (room.height - card.height) / 2 }
  const right = target.x + target.width
  const bottom = target.y + target.height
  const across = within(EDGE, target.x + (target.width - card.width) / 2, room.width - card.width - EDGE)
  const down = within(EDGE, target.y + (target.height - card.height) / 2, room.height - card.height - EDGE)
  const places: { side: Side; left: number; top: number; fits: boolean }[] = [
    { side: 'below', left: across, top: bottom + gap, fits: bottom + gap + card.height + EDGE <= room.height },
    { side: 'right', left: right + gap, top: down, fits: right + gap + card.width + EDGE <= room.width },
    { side: 'left', left: target.x - gap - card.width, top: down, fits: target.x - gap - card.width >= EDGE },
    { side: 'above', left: across, top: target.y - gap - card.height, fits: target.y - gap - card.height >= EDGE },
  ]
  const { side, left, top } = places.find((one) => one.fits) ?? {
    side: 'within' as Side,
    left: across,
    top: bottom - card.height - EDGE,
  }
  return { side, left, top }
}
export function placePointer(target: Box, side: Side, size: number, gap: number) {
  const middle = { left: target.x + (target.width - size) / 2, top: target.y + (target.height - size) / 2 }
  switch (side) {
    case 'below':
      return { ...middle, top: target.y + target.height + gap }
    case 'above':
      return { ...middle, top: target.y - gap - size }
    case 'right':
      return { ...middle, left: target.x + target.width + gap }
    case 'left':
      return { ...middle, left: target.x - gap - size }
    case 'within':
      return middle
  }
}
function outline({ x, y, width, height }: Box, radius: number): string {
  const r = Math.min(radius, width / 2, height / 2)
  const turn = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`
  const wide = width - 2 * r
  const tall = height - 2 * r
  return `M${x + r} ${y}h${wide}${turn(r, r)}v${tall}${turn(-r, r)}h${-wide}${turn(-r, -r)}v${-tall}${turn(r, -r)}z`
}
export function allBut(hole: Box, radius: number, room: Size): string {
  return `path(evenodd, "${outline({ x: 0, y: 0, ...room }, 0)}${outline(hole, radius)}")`
}

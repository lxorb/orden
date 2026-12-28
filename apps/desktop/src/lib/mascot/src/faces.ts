export const NUMBERS = /-?\d+(?:\.\d+)?/g
export const numbers = (path: string) => (path.match(NUMBERS) ?? []).map(Number)
export const redrawn = (path: string, to: (n: number, at: number) => number) => {
  let at = 0
  return path.replace(NUMBERS, (n) => String(Math.round(to(Number(n), at++) * 100) / 100))
}
const moved = (path: string, by: number) => redrawn(path, (n, at) => (at % 2 ? n : n + by))
const flipped = (path: string) => redrawn(path, (n, at) => (at % 2 ? n : -n))
const nothing = (path: string) => redrawn(path, () => 0)

function oval(left: number, top: number, right: number, bottom: number): string {
  const [l, t, r, b] = [left, top, right, bottom].map((n) => (n * 0.5523).toFixed(2))
  return `M${left} 0C${left} ${t} ${l} ${top} 0 ${top}C${r} ${top} ${right} ${t} ${right} 0C${right} ${b} ${r} ${bottom} 0 ${bottom}C${l} ${bottom} ${left} ${b} ${left} 0Z`
}
const ball = (r: number) => oval(-r, -r, r, r)

export type Part = readonly string[]
const eye = (line: string, ink = nothing(ball(1)), y = -32): Part => [
  `M-34 ${y + 15}C-25 ${y - 4} 25 ${y - 4} 34 ${y + 15}`,
  line,
  ink,
]
const LID = { half: 17, y: 4 }
export const closed = ([, line = '', ink = '']: Part): Part => {
  const half = numbers(line).reduce((most, n, at) => (at % 2 ? most : Math.max(most, n)), 0)
  const shut = (path: string) => redrawn(path, (n, at) => (at % 2 ? LID.y : (n * LID.half) / half))
  return eye(shut(line), shut(ink), -28)
}
const WEARY = `M-19 -15L19 -15${oval(-14, -7, 14, 15)}`
const TEAR = 'M0 22C1 26 6 29 6 34C6 42 -6 42 -6 34C-6 29 -1 26 0 22Z'
const SQUARE = 'M-15 -13L15 -13L15 13L-15 13Z'
const HEART = 'M-18 -6C-18 -17 -4 -18 0 -8C4 -18 18 -17 18 -6C18 4 6 11 0 16C-6 11 -18 4 -18 -6Z'
const STAR = 'M-20 0C-7 -3 -2 -8 0 -22C2 -8 7 -3 20 0C7 3 2 8 0 22C-2 8 -7 3 -20 0Z'
const SWIRL = 'M6 -6L6 3C6 11 19 10 19 0C19 -11 11 -19 0 -19C-11 -19 -19 -11 -19 0C-19 11 -11 19 0 19C5 19 9 18 12 16'
const EYES = {
  '°': eye(ball(12)),
  '–': closed(eye(ball(12))),
  ᵔ: eye(oval(-13, -13, 13, -13)),
  ᵕ: eye(oval(-13, 13, 13, 13)),
  '◔': eye(ball(16), oval(0, -16, 16, 0), -37),
  '◐': eye(ball(16), oval(-16, -16, 0, 16), -35),
  '◑': eye(ball(16), oval(0, -16, 16, 16), -35),
  '◉': eye(ball(18), ball(9), -40),
  ಥ: eye(WEARY, `${ball(4)}${TEAR}`, -36),
  ಠ: eye(WEARY, ball(4), -34),
  '≖': eye('M-19 -9L19 -9M-19 9L19 9', ball(6)),
  '×': eye('M-11 -11L11 11M11 -11L-11 11'),
  '@': eye(`${ball(6)}${SWIRL}`, nothing(ball(1)), -39),
  '■': eye(SQUARE, SQUARE, -34),
  '♡': eye(HEART, nothing(HEART), -36),
  '✧': eye(STAR, nothing(STAR), -39),
  '✦': eye(STAR, STAR, -39),
}
const NOSE = 'M-9 -20L-9 6C4 6 14 13 14 26C14 38 4 45 -12 44'
const MOUTHS = {
  smile: [NOSE, 'M-34 47C-24 66 24 66 34 47'],
  frown: [NOSE, 'M-14 65C-9 53 9 53 14 65'],
  flat: [NOSE, 'M-34 58C-24 58 24 58 34 58'],
  kiss: ['M10 6C-2 -2 -12 6 -10 13C-9 19 -2 20 4 20C-4 20 -12 22 -12 30C-12 40 2 44 12 36'],
}
const SIDE = 'M-120 -34C-140 -8 -140 28 -120 54'
const both = (left: string) => [left, flipped(left)] as const
const hug = (hand: string) =>
  [`${moved(SIDE, -66)}${moved(hand, -182)}`, `${flipped(SIDE)}${moved(hand, 150)}`] as const
const ARMS = {
  none: both(SIDE),
  shrug: both(`${SIDE}M-222 -34L-196 -34L-172 48L-146 48`),
  drop: both(`${SIDE}M-222 -8L-198 -14L-172 48L-146 48`),
  hug: hug('M0 10C20 -4 48 -4 50 14C51 30 32 38 12 38M38 -20L46 -10M51 -26L59 -16'),
  squeeze: hug('M8 16C24 6 44 6 45 20C46 33 32 39 18 39M40 -12L46 -4M50 -18L57 -9'),
  flex: both(
    `${SIDE}M-150 46L-180 46C-206 46 -212 30 -212 10C-212 -14 -202 -26 -186 -26C-170 -26 -166 -14 -172 -6C-178 2 -190 -2 -188 -12`,
  ),
}

type Eye = keyof typeof EYES
type Mouth = keyof typeof MOUTHS
export interface Face {
  eyes: readonly [Eye, Eye]
  mouth: Mouth
  arms: keyof typeof ARMS
  prop: 'zzz' | 'sweat' | 'question' | 'note' | 'sparkle' | 'wave' | null
}
export type Drawn = readonly Part[]
export const isEye = (at: number) => at % 2 === 1
export const drawn = ({ eyes: [left, right], mouth, arms }: Face): Drawn => [
  [ARMS[arms][0]],
  EYES[left],
  MOUTHS[mouth],
  EYES[right],
  [ARMS[arms][1]],
]
export const asleep = (face: Drawn): Drawn => face.map((part, at) => (isEye(at) ? closed(part) : part))

export interface Frame {
  change: Partial<Face>
  ms: number
}
export interface Look {
  rest: Face
  motion?: 'bob' | 'tilt' | 'wobble' | 'pulse' | 'shimmer'
  moves: readonly (readonly Frame[])[]
}
const face = (one: Eye, mouth: Mouth = 'smile', more: Partial<Face> = {}): Face => ({
  eyes: [one, one],
  mouth,
  arms: 'none',
  prop: null,
  ...more,
})
const eyes = (left: Eye, right = left, ms = 40): Frame => ({ change: { eyes: [left, right] }, ms })
const mouth = (shape: Mouth, ms: number): Frame => ({ change: { mouth: shape }, ms })
const pause = (ms: number): Frame => ({ change: {}, ms })
const blink = [eyes('–')]
const blinks = [blink, blink, [eyes('–'), pause(50), eyes('–')]]
const wink = [eyes('°', '–', 260)]

const MOOD_LOOKS = {
  happy: { rest: face('°'), moves: [...blinks, wink] },
  unsure: { rest: face('°', 'frown'), moves: [...blinks, [mouth('smile', 260)]] },
  crying: { rest: face('ಥ'), moves: [[mouth('frown', 180)], [mouth('frown', 60), pause(40), mouth('frown', 200)]] },
  proud: {
    rest: face('ᵔ'),
    motion: 'bob',
    moves: [[eyes('°', '°', 360)], [{ change: { prop: 'sparkle' }, ms: 1100 }]],
  },
  shrug: {
    rest: face('°', 'smile', { arms: 'shrug' }),
    moves: [...blinks, [{ change: { arms: 'drop' }, ms: 200 }]],
  },
  bored: { rest: face('°', 'flat'), moves: [[eyes('–', '–', 520)], [eyes('◔', '◔', 700)]] },
  sleepy: { rest: face('–', 'smile', { prop: 'zzz' }), motion: 'bob', moves: [[eyes('°', '–', 700)]] },
  thinking: {
    rest: face('◔', 'flat'),
    motion: 'shimmer',
    moves: [[mouth('frown', 500)], [eyes('◐', '◐', 500)], blink],
  },
  offline: { rest: face('◐', 'flat'), moves: [[eyes('◑', '◑', 700)], ...blinks] },
  lost: { rest: face('°', 'flat', { prop: 'question' }), motion: 'tilt', moves: [...blinks, [mouth('frown', 400)]] },
  suspicious: { rest: face('≖'), moves: [[eyes('°', '°', 300)], [mouth('flat', 400)]] },
  stern: { rest: face('ಠ', 'frown'), moves: [...blinks, [mouth('flat', 400)]] },
  shocked: { rest: face('◉', 'frown'), moves: [...blinks, [mouth('flat', 300)]] },
  dizzy: { rest: face('×'), motion: 'wobble', moves: [[eyes('@', '@', 500)], [mouth('frown', 300)]] },
  nervous: { rest: face('°', 'smile', { prop: 'sweat' }), moves: [[mouth('flat', 300)], ...blinks] },
  relieved: {
    rest: face('ᵕ'),
    motion: 'bob',
    moves: [[eyes('°', '°', 320)], [{ change: { prop: 'sweat' }, ms: 1400 }]],
  },
  cool: { rest: face('■'), moves: [[eyes('°', '°', 400)], [mouth('flat', 300)]] },
  love: { rest: face('♡'), motion: 'pulse', moves: blinks },
  excited: { rest: face('✧'), motion: 'bob', moves: [[eyes('✦', '✦', 60), pause(20), eyes('✦', '✦', 60)]] },
  waving: { rest: face('°', 'smile', { prop: 'wave' }), moves: [...blinks, wink] },
  hug: { rest: face('°', 'smile', { arms: 'hug' }), moves: [...blinks, [{ change: { arms: 'squeeze' }, ms: 400 }]] },
  flexing: { rest: face('°', 'smile', { arms: 'flex' }), motion: 'bob', moves: [...blinks, wink] },
  innocent: { rest: face('°', 'kiss', { prop: 'note' }), moves: [[eyes('◐', '◐', 600)], ...blinks] },
} satisfies Record<string, Look>
export type Mood = keyof typeof MOOD_LOOKS
export const LOOKS: Record<Mood, Look> = MOOD_LOOKS
export const MOODS = Object.keys(LOOKS) as Mood[]

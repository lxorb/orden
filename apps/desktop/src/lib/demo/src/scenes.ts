import type { CanvasEdge, CanvasNode } from '@orden/markdown/canvas'
import type { Point } from './pointer'
import { BASE, PAGE, PLAN, PRESS } from './space'

export const TEAM = [
  { name: 'Mara Lind', dark: '#e9973f', light: '#ec7500' },
  { name: 'Jonas Weber', dark: '#53dfdd', light: '#00b3b0' },
  { name: 'Aiko Tan', dark: '#a882ff', light: '#7852ee' },
] as const
export const HOME: readonly [Point, Point, Point] = [
  { x: -250, y: 230 },
  { x: -150, y: 150 },
  { x: 60, y: 135 },
]
export const cardsOf = (origin: string): CanvasNode[] => [
  { id: 'week', type: 'group', label: 'Launch week', x: -560, y: -300, width: 400, height: 470 },
  { id: 'plan', type: 'file', file: PLAN, x: -530, y: -260, width: 340, height: 250, color: '5' },
  {
    id: 'voice',
    type: 'text',
    text: '## Brand voice\nCalm, quick, a little dry.',
    x: -530,
    y: 30,
    width: 340,
    height: 110,
    color: '2',
  },
  {
    id: 'ride',
    type: 'text',
    text: '## Ride test\n- Saturday 09:00\n- River loop, 14 km',
    x: -100,
    y: -260,
    width: 280,
    height: 130,
    color: '4',
  },
  {
    id: 'page',
    type: 'text',
    text: `### [Kestrel One](${origin}${PAGE})\nThe launch page, live`,
    x: 280,
    y: -260,
    width: 300,
    height: 100,
  },
  { id: 'press', type: 'file', file: PRESS, x: 280, y: 10, width: 300, height: 170, color: '3' },
  { id: 'bike', type: 'file', file: `${origin}${BASE}demo/bike.svg`, x: -100, y: -90, width: 300, height: 200 },
]
export const LINES: readonly CanvasEdge[] = [
  { id: 'plan-voice', fromNode: 'plan', fromSide: 'bottom', toNode: 'voice', toSide: 'top', toEnd: 'arrow' },
  { id: 'plan-ride', fromNode: 'plan', fromSide: 'right', toNode: 'ride', toSide: 'left', toEnd: 'arrow' },
]

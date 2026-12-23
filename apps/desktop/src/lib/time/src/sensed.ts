import { isNumber, isRecord } from '../../platform/src/api'
import { type Readings, readingsIn } from './minutes'

export interface Sensed extends Readings {
  idleMs: number | null
  front: boolean
  app: string | null
}
const LONGEST_APP = 80
function appOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\.(exe|app)$/i, '')
    .trim()
    .slice(0, LONGEST_APP)
  return name || null
}
export function sensedOf(value: unknown): Sensed | null {
  if (!isRecord(value)) return null
  const { idleMs, front, app } = value
  return {
    idleMs: isNumber(idleMs) && idleMs >= 0 ? idleMs : null,
    front: front === true,
    app: appOf(app),
    ...readingsIn(value),
  }
}
export const withIdle = (said: Sensed, idleMs: number): Sensed => (said.idleMs === null ? { ...said, idleMs } : said)

import { dateAt, wallOf } from '../dates'
import type { Context } from '../types'

export function clockOf(now: Date, zone?: string): Pick<Context, 'today' | 'now' | 'zone'> {
  const { iso: today, time = '' } = dateAt(wallOf(now.getTime(), zone))
  return { today, now: `${today}T${time.slice(0, 8)}`, ...(zone && { zone }) }
}

import { asked } from '../../crate/src/api'
import { method, platform } from '../../platform/src/api'

export const REMINDERS_PLUGIN = 'orden-phone-reminders'
export interface PhoneAlarms {
  worded: boolean
  plan(word: string, json: string): unknown
}
export function alarmsHere(): PhoneAlarms | undefined {
  const plan = method('reminders')
  if (plan) return { worded: true, plan }
  if (platform() !== 'ios') return undefined
  return {
    worded: false,
    plan: (_word, json) => asked(`plugin:${REMINDERS_PLUGIN}|schedule`, JSON.parse(json) as Record<string, unknown>),
  }
}

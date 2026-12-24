import { invoke, isString, method, platform } from '../../platform/src/api'

export const REMINDERS_PLUGIN = 'orden-phone-reminders'
export const PAGE_CALLS = ['schedule', 'taken'] as const
export interface PhoneAlarms {
  worded: boolean
  plan(word: string, json: string): unknown
  taken(word: string): string | Promise<string>
}
const call = (command: (typeof PAGE_CALLS)[number]) => `plugin:${REMINDERS_PLUGIN}|${command}`
export function alarmsHere(): PhoneAlarms | undefined {
  const plan = method('reminders')
  const taken = method('remindersTaken')
  if (plan && taken) return { worded: true, plan, taken }
  if (platform() !== 'ios') return undefined
  return {
    worded: false,
    plan: (_word, json) => invoke(call('schedule'), JSON.parse(json) as Record<string, unknown>),
    taken: async () => {
      const held = await invoke<unknown>(call('taken'))
      return isString(held) ? held : '[]'
    },
  }
}

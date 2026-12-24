import { asked } from '../../crate/src/api'
import { isRecord, isString, method, parsed, platform } from '../../platform/src/api'

export const REMINDERS_PLUGIN = 'orden-phone-reminders'
export const PAGE_CALLS = ['schedule', 'taken'] as const
export interface PhoneAlarms {
  worded: boolean
  plan(word: string, json: string): void
  taken(word: string): Promise<string>
}
const call = (command: (typeof PAGE_CALLS)[number]) => `plugin:${REMINDERS_PLUGIN}|${command}`
export function alarmsHere(): PhoneAlarms | undefined {
  const plan = method('reminders')
  const taken = method('remindersTaken')
  if (plan && taken) return { worded: true, plan, taken: (word) => Promise.resolve(taken(word)) }
  if (platform() !== 'ios') return undefined
  return {
    worded: false,
    plan: (_word, json) => {
      const read = parsed(json)
      if (isRecord(read)) void asked(call('schedule'), read).catch(() => undefined)
    },
    taken: () =>
      asked(call('taken')).then(
        (held) => (isString(held) ? held : '[]'),
        () => '[]',
      ),
  }
}

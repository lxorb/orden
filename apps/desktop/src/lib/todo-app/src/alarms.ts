import { invoke, method, platform } from '../../platform/src/api'

export const REMINDERS_PLUGIN = 'orden-phone-reminders'
export const PAGE_CALLS = ['schedule', 'taken'] as const
export interface PhoneAlarms {
  worded: boolean
  plan(word: string, json: string): void
  taken(word: string): Promise<string>
}
const call = (command: (typeof PAGE_CALLS)[number]) => `plugin:${REMINDERS_PLUGIN}|${command}`
function planOf(json: string): Record<string, unknown> | null {
  try {
    const read: unknown = JSON.parse(json)
    return typeof read === 'object' && read !== null && !Array.isArray(read) ? (read as Record<string, unknown>) : null
  } catch {
    return null
  }
}
export function alarmsHere(): PhoneAlarms | undefined {
  const plan = method('reminders')
  const taken = method('remindersTaken')
  if (plan && taken) return { worded: true, plan, taken: (word) => Promise.resolve(taken(word)) }
  if (platform() !== 'ios') return undefined
  return {
    worded: false,
    plan: (_word, json) => {
      const read = planOf(json)
      if (read) void invoke<null>(call('schedule'), read).catch(() => undefined)
    },
    taken: () =>
      invoke<unknown>(call('taken')).then(
        (held) => (typeof held === 'string' ? held : '[]'),
        () => '[]',
      ),
  }
}

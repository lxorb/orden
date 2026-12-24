import { untilLoaded } from '@orden/contracts'
import { log } from '../../platform/src/api'

export async function orSay(words: string | null, work: Promise<unknown>): Promise<boolean> {
  try {
    await work
    return true
  } catch (error) {
    log('warn', `terminal: ${words ?? 'not saved'}: ${error instanceof Error ? error.name : 'refused'}`)
    if (words === null) return false
    const { busy } = await untilLoaded(() => import('../../ui-kit/src/api'))
    busy.failed(words)
    return false
  }
}
export const orMayRun = (name: string | null, ending: Promise<unknown>): Promise<boolean> =>
  orSay(`Could not end ${name ?? 'the terminal'}. It may still be running`, ending)

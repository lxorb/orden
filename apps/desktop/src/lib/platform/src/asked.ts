import { WriteRefused } from '@orden/contracts'
import { stands } from './invariant'
import { log, toldRefused } from './log'

export async function asked<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (error: unknown) {
    if (toldRefused(error)) return null
    throw error
  }
}
export function quietly(error: unknown): undefined {
  stands(!(error instanceof WriteRefused && error.why === 'unclear'), 'a write names its place plainly')
  log('warn', `went on without it: ${kindOf(error)}`)
}
function kindOf(error: unknown): string {
  const [number] = /os error \d+/.exec(String(error)) ?? []
  if (!(error instanceof Error)) return number ?? 'an answer of the app itself'
  const at = /[\w-]+\.js:\d+:\d+/.exec(error.stack?.replace(error.message, '') ?? '')
  return [number ? `${error.name}, ${number}` : error.name, ...(at ?? [])].join(' at ')
}
type Later<T> = [Extract<T, PromiseLike<unknown>>] extends [never] ? [] : [never]
type Read<T> = [Exclude<T, undefined>] extends [NonNullable<unknown> | null] ? Later<T> : [never]
export function tried<T>(read: () => T, ..._none: unknown extends T ? [] : Read<T>): T | null {
  try {
    return read()
  } catch {
    return null
  }
}

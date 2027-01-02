import type { Context } from 'hono'
import { type App, personOf, said, sha256, tokenIn } from '../../../sync-server/src/api'
import { deviceOfSession } from '../hub/devices'

export async function deviceOf(context: Context<App>): Promise<string> {
  const who = context.get('who')
  if (who.kind === 'guest') return personOf(who)
  const header = context.req.header('authorization')
  if (who.program) return await programDevice(tokenIn(header) ?? '')
  const asked = said((name) => context.req.header(name), 'device-id') ?? ''
  const device = await deviceOfSession(context.env, who.user.id, header, asked)
  if (device) return device
  return `session:${(await sha256(tokenIn(header) ?? '')).slice(0, 16)}`
}
const PROGRAM = 'program:'
export const CONNECTOR = 'Orden connector'
export async function programDevice(token: string): Promise<string> {
  return `${PROGRAM}${(await sha256(token)).slice(0, 16)}`
}
export const isProgram = (device: string | null): boolean => device?.startsWith(PROGRAM) === true

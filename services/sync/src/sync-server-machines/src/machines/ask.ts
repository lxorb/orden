import { askObject, type Env, erasedOf } from '../../../sync-server/src/api'
export type MachineAsk =
  | 'join'
  | 'start'
  | 'stop'
  | 'state'
  | 'typing'
  | 'revoke'
  | 'signedout'
  | 'end'
  | 'erase'
  | 'restart'
  | 'reboot'
  | 'host'
  | 'sessions'
export async function askMachine(
  env: Env,
  id: string,
  ask: MachineAsk,
  headers: Record<string, string> = {},
): Promise<Response | null> {
  const namespace = env.MACHINES
  if (!namespace) return null
  const place =
    typeof namespace.jurisdiction === 'function' && !env.MACHINE_DEV_ORDEND ? namespace.jurisdiction('eu') : namespace
  const asked = { ...headers, 'x-orden-machine': ask, 'x-orden-id': id }
  return await askObject(place, id, () => new Request(`https://machine.invalid/${ask}`, { headers: asked }))
}
export const stateSaid = async (answer: Response | null) => answer && (await answer.json<{ state: string }>()).state
export async function eraseMachines(env: Env, ids: readonly string[]): Promise<string[]> {
  return await erasedOf(env.MACHINES, ids, (id) => askMachine(env, id, 'erase'))
}

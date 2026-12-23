import { invoke } from '../../platform/src/api'
import { remote } from './remote/hosts.svelte'
import { madeNow } from './remote/open'
import { isPlain } from './remote/plain'
import { endKept } from './source'
import { hostIdOf, type Spec } from './spec'

export function held(key: string): Promise<boolean> {
  if (!key) return Promise.resolve(false)
  return invoke<unknown>('pty_held', { key }).then(
    (found) => found === true,
    () => false,
  )
}
export function holds(host: string): boolean {
  return !isPlain(host) && !remote.byId(host)?.command
}
export async function endLeft({ shell, key, via }: Spec, begun = false): Promise<void> {
  if (!key) return
  const host = hostIdOf(shell)
  if (host === null || via || (await held(key))) {
    endKept(key)
    return
  }
  await remote.ready()
  if (holds(host) && (begun || !madeNow(key)))
    await invoke('remote_end', { host, key }).catch(() => undefined)
}

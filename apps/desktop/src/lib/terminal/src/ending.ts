import { invoke } from '../../platform/src/api'
import { named } from './leaving.svelte'
import { orMayRun } from './or-say'
import { heldRows } from './remote/held.svelte'
import { remote } from './remote/hosts.svelte'
import { madeNow } from './remote/open'
import { isPlain } from './remote/plain'
import type { Allowed } from './running'
import { endKept, type PtySource } from './source'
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
export async function onHost({ shell, key, via }: Spec): Promise<string | null> {
  const host = hostIdOf(shell)
  if (host === null || via) return null
  await remote.ready()
  return holds(host) && !madeNow(key) ? host : null
}
export async function endLeft(spec: Spec, may: Allowed, source: PtySource | null = null): Promise<void> {
  const { key } = spec
  await source?.begun
  const row = (await heldRows()).find((one) => one.key === key)
  const host = row || (await held(key)) ? null : await onHost(spec)
  source?.leave()
  if (!key || named(key) || row?.watched) return
  await orMayRun(spec.name, host === null ? endKept(key, may) : invoke('remote_end', { host, key }))
}

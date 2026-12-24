import { portOf } from '@orden/contracts'
import { invoke, platform } from '../../../platform/src/api'
import type { LocalKind } from '../kinds'
import { ai } from '../store.svelte'
import { nameIn } from '../vault/shelf'
import { PROGRAMS } from './programs'

const posix = (word: string) => `'${word.replace(/'/g, `'\\''`)}'`
export function loginLine(
  kind: LocalKind,
  program: string,
  windows: boolean,
  out = false,
  home: string | null = null,
): string {
  const { signIn, signOut, home: variable } = PROGRAMS[kind]
  const line = `${windows ? `"${program}"` : posix(program)} ${out ? signOut : signIn}`.trim()
  if (!home) return line
  return windows ? `set "${variable}=${home}" && ${line}` : `${variable}=${posix(home)} ${line}`
}
const SAYS_POSIX = /(?:^|\/)(?:(?:ba|z|da|k|mk)?sh|fish)$/
export function signingShell<T extends { id: string }>(
  list: readonly T[],
  chosen: T | undefined,
  windows: boolean,
): T | undefined {
  const fits = (one: T) => (windows ? one.id === 'cmd' : SAYS_POSIX.test(one.id))
  return chosen && fits(chosen) ? chosen : (list.find(fits) ?? chosen)
}
export async function signIn({ id, kind }: { id: string; kind: LocalKind }, program: string, out = false) {
  const failed = () => new Error(out ? 'Could not sign out.' : 'Could not sign in.')
  const terminal = portOf('terminal.lines')
  if (!terminal.ok) throw failed()
  const home = await invoke<string | null>('ai_cli_home', { tool: kind, home: nameIn(await ai.login(id)) })
  const windows = platform() === 'windows'
  const line = `${loginLine(kind, program, windows, out, home)}\r`
  if (!(await terminal.value.typeIn(line, (list, chosen) => signingShell(list, chosen, windows)))) throw failed()
}

import { portOf } from '@orden/contracts'
import { invoke, platform } from '../../../platform/src/api'
import type { LocalKind } from '../providers'
import { ai } from '../store.svelte'
import { nameIn } from '../vault/shelf'

const LOGIN: Record<LocalKind, string> = {
  'claude-code': 'auth login',
  codex: 'login',
  'gemini-cli': '',
}
const LOGOUT: Record<LocalKind, string> = {
  'claude-code': 'auth logout',
  codex: 'logout',
  'gemini-cli': '',
}
const HOME_VARIABLE: Record<LocalKind, string> = {
  'claude-code': 'CLAUDE_CONFIG_DIR',
  codex: 'CODEX_HOME',
  'gemini-cli': 'GEMINI_CLI_HOME',
}
const posix = (word: string) => `'${word.replace(/'/g, `'\\''`)}'`
export function loginLine(
  kind: LocalKind,
  program: string,
  windows: boolean,
  out = false,
  home: string | null = null,
): string {
  const quoted = windows ? `"${program}"` : posix(program)
  const line = [quoted, (out ? LOGOUT : LOGIN)[kind]].filter(Boolean).join(' ')
  if (!home) return line
  return windows ? `set "${HOME_VARIABLE[kind]}=${home}" && ${line}` : `${HOME_VARIABLE[kind]}=${posix(home)} ${line}`
}
const SAYS_POSIX = /^(?:ba|z|da|k|mk)?sh$|^fish$/
export function signingShell<T extends { id: string }>(
  list: readonly T[],
  chosen: T | undefined,
  windows: boolean,
): T | undefined {
  if (windows) return list.find((one) => one.id === 'cmd') ?? chosen
  const posix = (one: T) => SAYS_POSIX.test(one.id.split('/').pop() ?? '')
  return chosen && posix(chosen) ? chosen : (list.find(posix) ?? chosen)
}
interface Signing {
  id: string
  kind: LocalKind
}
export async function signIn(account: Signing, program: string): Promise<boolean> {
  return await typeInTerminal(account, program, false)
}
export async function signOut(account: Signing, program: string): Promise<boolean> {
  return await typeInTerminal(account, program, true)
}
async function typeInTerminal({ id, kind }: Signing, program: string, out: boolean): Promise<boolean> {
  const terminal = portOf('terminal.lines')
  if (!terminal.ok) return false
  const home = await invoke<string | null>('ai_cli_home', { tool: kind, home: nameIn(await ai.login(id)) })
  const windows = platform() === 'windows'
  return await terminal.value.typeIn(`${loginLine(kind, program, windows, out, home)}\r`, (list, chosen) =>
    signingShell(list, chosen, windows),
  )
}

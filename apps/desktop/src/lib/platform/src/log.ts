import { sayNotice, SomeUnwritten, WriteRefused } from '@orden/contracts'
import { invoke, isDesktop, isNative } from './tauri'

export type Level = 'info' | 'warn' | 'error'
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi
const KEYS = /\b(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|xox[abpr]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g
export const tokensOut = (text: string): string =>
  text.replace(BEARER, (_whole: string, kind: string) => `${kind} <token>`).replace(KEYS, '<token>')
const KEPT = 200
const recent: string[] = []
export const recentLog = (): readonly string[] => recent
export function log(level: Level, said: string) {
  const message = tokensOut(said)
  const at = new Date().toISOString()
  recent.push(`${at} ${level} ${message}`)
  if (recent.length > KEPT) recent.splice(0, recent.length - KEPT)
  if (!isNative) return
  void invoke('write_log', { level, message, at }).catch(() => undefined)
}
function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}\n${error.stack ?? ''}`.trim()
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}
const RESIZE_LOOP = 'ResizeObserver loop'
const NOT_BROKEN = /^(?:AbortError|TypeError: (?:Failed to fetch|NetworkError|Load failed))/
function report(error: unknown) {
  if (!isDesktop) return
  const message = error instanceof Error ? `${error.name}: ${error.message}` : describe(error)
  if (message.startsWith(RESIZE_LOOP) || NOT_BROKEN.test(message)) return
  const stack = error instanceof Error ? (error.stack ?? '') : ''
  void invoke('crash_report_js', { message: tokensOut(message), stack: tokensOut(stack) }).catch(() => undefined)
}
export const SHARED_TO_READ = 'This folder is shared with you to read'
export function toldRefused(error: unknown): boolean {
  if (error instanceof SomeUnwritten) sayNotice(error.message)
  else if (error instanceof WriteRefused && error.why !== 'unclear') sayNotice(SHARED_TO_READ)
  else return false
  return true
}
export function collectErrors() {
  let resizeLoopSaid = false
  window.addEventListener('error', (event) => {
    const said = describe(event.error ?? event.message)
    if (said.startsWith(RESIZE_LOOP)) {
      if (resizeLoopSaid) return
      resizeLoopSaid = true
    }
    log('error', said)
    report(event.error ?? event.message)
  })
  window.addEventListener('unhandledrejection', (event) => {
    if (toldRefused(event.reason)) {
      log('warn', describe(event.reason))
      return
    }
    log('error', describe(event.reason))
    report(event.reason)
  })
  log('info', 'page loaded')
}

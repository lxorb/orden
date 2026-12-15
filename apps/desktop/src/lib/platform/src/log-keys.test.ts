import { WriteRefused } from '@orden/contracts'
import { expect, test, vi } from 'vitest'

const sent = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[])
vi.mock('./tauri', () => ({
  isNative: true,
  isDesktop: true,
  invoke: (command: string, args: Record<string, unknown>) => {
    sent.push({ command, args })
    return Promise.resolve()
  },
}))
const { collectErrors, log, recentLog } = await import('./log')
test('a key said in a log line never reaches the log file or the kept lines', () => {
  log('error', 'ai: 401 for key sk-proj-abcdefghijklmnop1234 with Bearer abcdef123456')
  const written = JSON.stringify(sent)
  expect(written).not.toContain('sk-proj-abcdefghijklmnop1234')
  expect(written).not.toContain('abcdef123456')
  expect(recentLog().join('\n')).not.toContain('sk-proj')
  expect(written).toContain('<token>')
})

const page = new EventTarget()
vi.stubGlobal('window', page)
collectErrors()
const rejected = (reason: unknown) => page.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }))

test('a write refused because the space may only be read that nobody caught is a warning, never a crash report', () => {
  sent.length = 0
  rejected(new WriteRefused('/Theirs/a.md', 'read'))
  expect(sent.map((one) => [one.command, one.args.level])).toEqual([['write_log', 'warn']])
})

test('a write refused for an unknown role or an unclear path that nobody caught is an error and a crash report', () => {
  for (const why of ['unguarded', 'unclear'] as const) {
    sent.length = 0
    rejected(new WriteRefused('/Theirs/a.md', why))
    expect(sent.map((one) => one.command)).toEqual(['write_log', 'crash_report_js'])
  }
})

test('any other rejection nobody caught is still an error and a crash report', () => {
  sent.length = 0
  rejected(new Error('broken'))
  expect(sent.map((one) => one.command)).toEqual(['write_log', 'crash_report_js'])
})

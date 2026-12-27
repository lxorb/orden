import { providePort, WriteRefused } from '@orden/contracts'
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
const { collectErrors, log, recentLog, SHARED_TO_READ } = await import('./log')
test('a key said in a log line never reaches the log file or the kept lines', async () => {
  log('error', 'ai: 401 for key sk-proj-abcdefghijklmnop1234 with Bearer abcdef123456')
  await vi.waitFor(() => expect(JSON.stringify(sent)).toContain('<token>'))
  const written = JSON.stringify(sent)
  expect(written).not.toContain('sk-proj-abcdefghijklmnop1234')
  expect(written).not.toContain('abcdef123456')
  expect(recentLog().join('\n')).not.toContain('sk-proj')
})

const page = new EventTarget()
vi.stubGlobal('window', page)
collectErrors()
const rejected = (reason: unknown) => page.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }))

test('a write the gate refused that nobody caught tells the person once, as a warning and never a crash report', async () => {
  for (const why of ['read', 'unguarded'] as const) {
    const say = vi.fn()
    const stop = providePort('shell.notice', { say })
    sent.length = 0
    rejected(new WriteRefused('/Theirs/a.md', why))
    stop()
    expect(say.mock.calls).toEqual([[SHARED_TO_READ]])
    await vi.waitFor(() => expect(sent.map((one) => [one.command, one.args.level])).toEqual([['write_log', 'warn']]))
  }
})

test('any other rejection nobody caught is an error and a crash report', async () => {
  for (const reason of [new Error('broken'), new WriteRefused('/a/../b.md', 'unclear')]) {
    sent.length = 0
    rejected(reason)
    await vi.waitFor(() => expect(sent.map((one) => one.command)).toEqual(['write_log', 'crash_report_js']))
  }
})

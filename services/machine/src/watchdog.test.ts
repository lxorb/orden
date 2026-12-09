import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { STALL, stalled } from './watchdog'

test('a loop is stalled once it has not turned for longer than the limit', () => {
  expect(stalled(0, STALL)).toBe(false)
  expect(stalled(0, STALL + 1)).toBe(true)
  expect(stalled(1000, 1500, 400)).toBe(true)
})
function held(holdFor: number, limit: number): Promise<string> {
  const module = pathToFileURL(join(import.meta.dirname, 'watchdog.ts')).href
  const script = `
    const { watch } = await import(${JSON.stringify(module)})
    watch(${String(limit)}, 50)
    setTimeout(() => {
      const end = Date.now() + ${String(holdFor)}
      while (Date.now() < end) {}
      process.stdout.write('survived')
      process.exit(0)
    }, 100)
  `
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  let out = ''
  child.stdout.on('data', (data: Buffer) => (out += data.toString()))
  return new Promise((resolve) => {
    child.on('exit', () => resolve(out))
  })
}
test('a process whose loop is stuck is ended by its own watchdog', async () => {
  expect(await held(10_000, 400)).toBe('')
})
test('a loop busy for less than the limit is left alone', async () => {
  expect(await held(150, 4000)).toBe('survived')
})

import { flushSync, tick } from 'svelte'
import { vi } from 'vitest'

const frame = () =>
  new Promise((done) => {
    if (typeof requestAnimationFrame !== 'function') return void setTimeout(done)
    requestAnimationFrame(() => done(undefined))
    setTimeout(done, 20)
  })
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 4; turn++) {
    await vi.dynamicImportSettled()
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
    else await frame()
    await tick()
    flushSync()
  }
}
export const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
export function after(ms: number, run: () => void): () => void {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}
export async function tableHeard(): Promise<void> {
  for (let turn = 0; turn < 40; turn++) await new Promise((go) => setImmediate(go))
}
export async function elapse(ms: number): Promise<void> {
  await vi.dynamicImportSettled()
  await tableHeard()
  await vi.advanceTimersByTimeAsync(ms)
  await vi.dynamicImportSettled()
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
}
export async function elapseAnswered(ms: number, owed: ReadonlySet<Promise<unknown>>): Promise<void> {
  const end = Date.now() + ms
  const until = setTimeout(() => undefined, ms)
  for (;;) {
    while (owed.size > 0) {
      await Promise.allSettled([...owed])
      await elapse(0)
    }
    await vi.dynamicImportSettled()
    if (owed.size > 0) continue
    if (Date.now() >= end) break
    await vi.advanceTimersToNextTimerAsync()
  }
  clearTimeout(until)
  await elapse(0)
}
export async function idle(ms: number): Promise<void> {
  await new Promise((done) => setTimeout(done, ms))
  await settle()
}

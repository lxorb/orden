import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { owes, settleUp, stillWriting, surfacesToWords, writeOwed, writing, written } from '../src/api'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
describe('the module stands on its own', () => {
  test('imports nothing at all, so every module that owes a write can reach it', () => {
    const imports = sources(SRC).flatMap((file) => [
      ...readFileSync(file, 'utf8').matchAll(/^import .* from '([^']+)'/gm),
    ])
    expect(imports.map((found) => found[1])).toEqual([])
  })
})
describe('what is owed before the app goes', () => {
  test('is written in order, and one that throws is reported and stops none after it', () => {
    const reported = vi.fn()
    vi.stubGlobal('reportError', reported)
    onTestFinished(() => void vi.unstubAllGlobals())
    const turns = ['end', 'last', 'work', 'words'] as const
    const order: string[] = []
    for (const turn of turns) {
      owes(turn, () => {
        throw new Error(turn)
      })
      owes(turn, () => order.push(turn))
    }
    surfacesToWords()
    expect(order.splice(0)).toEqual(['words'])
    writeOwed()
    expect(order.splice(0)).toEqual(['words', 'work', 'last'])
    reported.mockClear()
    settleUp()
    expect(order).toEqual(['words', 'work', 'last', 'end'])
    expect(reported.mock.calls.map(([error]) => (error as Error).message)).toEqual(['words', 'work', 'last', 'end'])
  })
  test('a write underway is waited for, and a failed one holds nothing up and is not hidden', async () => {
    const theirs = process.listeners('unhandledRejection')
    const heard: unknown[] = []
    const hear = (reason: unknown) => void heard.push(reason)
    process.removeAllListeners('unhandledRejection')
    process.on('unhandledRejection', hear)
    onTestFinished(() => {
      process.off('unhandledRejection', hear)
      for (const one of theirs) process.on('unhandledRejection', one)
    })
    let finish: () => void = () => undefined
    const failed = new Error('disk full')
    writing(new Promise<void>((resolve) => (finish = resolve)))
    writing(Promise.reject(failed))
    expect(stillWriting()).toBe(true)
    const done = written()
    finish()
    await done
    expect(stillWriting()).toBe(false)
    await vi.waitFor(() => expect(heard).toEqual([failed]))
  })
})

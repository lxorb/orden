import { afterEach, describe, expect, test, vi } from 'vitest'
import { addingOnce, asking, type Said } from './channel'

describe('a task the app was slow to answer for', () => {
  const task = { title: 'Call mum', labels: [] }
  afterEach(() => {
    vi.useRealTimers()
  })
  test('is sent again under the same id, and only that task', async () => {
    vi.useFakeTimers()
    const sent: Said[] = []
    const asked = asking((said) => sent.push(said), 10_000)
    const first = asked.ask(task, false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await first).toBe(false)
    const again = asked.ask(task, false)
    const other = asked.ask({ ...task, title: 'Call dad' }, false)
    const [one, two, three] = sent.map((said) => (said.kind === 'task' ? said.id : ''))
    expect(two).toBe(one)
    expect(three).not.toBe(one)
    asked.answered(one ?? '', true)
    asked.answered(three ?? '', true)
    expect(await again).toBe(true)
    expect(await other).toBe(true)
    void asked.ask(task, false)
    expect(sent.at(-1)).toMatchObject({ kind: 'task' })
    expect((sent.at(-1) as { id: string }).id).not.toBe(one)
  })
  test('is added once by the app however often it is asked for', async () => {
    let finish: (ok: boolean) => void = () => undefined
    const add = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
    const added = addingOnce(add)
    const first = added('a', task, false)
    const second = added('a', task, false)
    finish(true)
    expect(await first).toBe(true)
    expect(await second).toBe(true)
    expect(await added('a', task, false)).toBe(true)
    expect(add).toHaveBeenCalledTimes(1)
  })
  test('is added again when the first try failed', async () => {
    const add = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('disk'))
    add.mockResolvedValue(true)
    const added = addingOnce(add)
    expect(await added('b', task, false)).toBe(false)
    expect(await added('b', task, false)).toBe(false)
    expect(await added('b', task, false)).toBe(true)
    expect(add).toHaveBeenCalledTimes(3)
  })
})

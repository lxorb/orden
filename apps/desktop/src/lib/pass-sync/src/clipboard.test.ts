import { fake } from '../test/fake-device'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { clearedWhenDue, copySecret, isPassSecret, type Clipboard } from './clipboard'

function board(readable = true): Clipboard & { held: string; writes: string[]; behind: boolean } {
  const one = {
    held: '',
    behind: false,
    writes: [] as string[],
    read: () => (readable && !one.behind ? Promise.resolve(one.held) : Promise.reject(new Error('denied'))),
    write: (text: string) => {
      if (!text && one.behind) return Promise.reject(new Error('not in front'))
      one.held = text
      one.writes.push(text)
      return Promise.resolve(true)
    },
  }
  return one
}
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})
describe('a copied secret', () => {
  test('is cleared after the time chosen while the clipboard still holds it', async () => {
    const clipboard = board()
    await copySecret('s3cret', 15, clipboard)
    expect(clipboard.held).toBe('s3cret')
    await vi.advanceTimersByTimeAsync(14_000)
    expect(clipboard.held).toBe('s3cret')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(clipboard.held).toBe('')
  })
  test('is left alone when something else was copied since', async () => {
    const clipboard = board()
    await copySecret('s3cret', 15, clipboard)
    clipboard.held = 'a link'
    await vi.advanceTimersByTimeAsync(15_000)
    expect(clipboard.held).toBe('a link')
    expect(clipboard.writes).toEqual(['s3cret'])
  })
  test('is cleared when the clipboard cannot be read', async () => {
    const clipboard = board(false)
    await copySecret('s3cret', 60, clipboard)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(clipboard.writes).toEqual(['s3cret', ''])
  })
  test('refused while the window is behind is cleared when it is in front again', async () => {
    const clipboard = board()
    await copySecret('s3cret', 15, clipboard)
    clipboard.behind = true
    await vi.advanceTimersByTimeAsync(20_000)
    expect(clipboard.held).toBe('s3cret')
    clipboard.behind = false
    await clearedWhenDue(clipboard)
    expect(clipboard.held).toBe('')
  })
  test('copied while an earlier one is being cleared stays its own time', async () => {
    const clipboard = board()
    await copySecret('first', 15, clipboard)
    vi.setSystemTime(Date.now() + 15_000)
    const clearing = clearedWhenDue(clipboard)
    await copySecret('second', 15, clipboard)
    await clearing
    expect(clipboard.held).toBe('second')
    await vi.advanceTimersByTimeAsync(15_000)
    expect(clipboard.held).toBe('')
  })
  test('that cannot be read is not cleared late, when it may be something else', async () => {
    const clipboard = board(false)
    await copySecret('s3cret', 15, clipboard)
    clipboard.behind = true
    await vi.advanceTimersByTimeAsync(20_000)
    clipboard.held = 'a page'
    clipboard.behind = false
    await clearedWhenDue(clipboard)
    expect(clipboard.held).toBe('a page')
  })
  test('is cleared by the next window when its own was closed before the time, at once for a clock set back', async () => {
    const clipboard = board()
    await copySecret('s3cret', 15, clipboard)
    expect([...fake.secrets.values()]).toEqual([expect.stringMatching(/^[0-9a-f]{4}$/)])
    vi.clearAllTimers()
    vi.resetModules()
    const next = await import('./clipboard')
    await next.clearedWhenDue(clipboard)
    expect(clipboard.held).toBe('s3cret')
    await vi.advanceTimersByTimeAsync(15_000)
    expect(clipboard.held).toBe('')
    await copySecret('s3cret', 15, clipboard)
    vi.setSystemTime(Date.now() - 5_000)
    await next.clearedWhenDue(clipboard)
    expect(clipboard.held).toBe('')
  })
  test('is never cleared when the reader chose never', async () => {
    const clipboard = board()
    await copySecret('s3cret', 0, clipboard)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(clipboard.held).toBe('s3cret')
  })
  test('copied again starts its own clock, and the first one does nothing', async () => {
    const clipboard = board(false)
    await copySecret('first', 15, clipboard)
    await vi.advanceTimersByTimeAsync(10_000)
    await copySecret('second', 60, clipboard)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(clipboard.held).toBe('second')
    await vi.advanceTimersByTimeAsync(50_000)
    expect(clipboard.writes).toEqual(['first', 'second', ''])
  })
  test('is known by its digest while it may be on the clipboard, and nothing else is', async () => {
    const clipboard = board()
    await copySecret('s3cret', 15, clipboard)
    expect(isPassSecret('s3cret')).toBe(true)
    expect(isPassSecret('s3cret ')).toBe(false)
    expect(isPassSecret('')).toBe(false)
    await copySecret('other', 15, clipboard)
    expect(isPassSecret('s3cret')).toBe(false)
    expect(isPassSecret('other')).toBe(true)
  })
})

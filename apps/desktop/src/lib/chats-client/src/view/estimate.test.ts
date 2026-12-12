import type { Message } from '@orden/chats'
import { expect, test } from 'vitest'
import { messageOf } from '../test-account'
import { estimate } from './estimate'
import type { Item } from './rows'
import { fileNameOf } from '@orden/chats/file-name'

function row(more: Partial<Message> = {}, head = true): Item {
  return {
    kind: 'message',
    key: 'm',
    head,
    pending: false,
    message: messageOf(1, { id: 'm', at: 0, author: 'user:emil', body: 'hello', ...more }),
  }
}
test('a group’s first row is taller than the rows that follow it', () => {
  expect(estimate(row(), 800)).toBeGreaterThan(estimate(row({}, false), 800))
})
test('long words wrap into more lines at a narrower column', () => {
  const long = row({ body: 'word '.repeat(200) })
  expect(estimate(long, 400)).toBeGreaterThan(estimate(long, 1200))
})
test('a picture is as tall as it will be drawn, from the size the sender stated', () => {
  const picture = row({
    body: '',
    files: [{ hash: 'a', name: fileNameOf('p'), size: 1, type: 'image/webp', width: 960, height: 720 }],
  })
  expect(estimate(picture, 1000)).toBe(30 + 360 + 6)
})
test('a message of emoji alone is as tall as its big emoji (lxorb/orden-issues#1906)', () => {
  expect(estimate(row({ body: '🎉🎉' }, false), 800)).toBe(6 + 40)
  expect(estimate(row({ body: 'ok' }, false), 800)).toBe(6 + 22)
})
test('a day and the New line are their own heights', () => {
  expect(estimate({ kind: 'day', key: 'd', day: '2026-10-07', at: 0 }, 800)).toBe(36)
  expect(estimate({ kind: 'new', key: 'new', at: null }, 800)).toBe(24)
  expect(estimate({ kind: 'new', key: 'new', at: 0 }, 800)).toBe(32)
})

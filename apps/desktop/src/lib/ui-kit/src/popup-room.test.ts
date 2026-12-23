// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { keptIn, popupRoom } from './popup-room'
import { viewport } from './viewport.svelte'

const root = document.documentElement
afterEach(() => {
  root.removeAttribute('style')
  viewport.keyboard = 0
})
test('a popup keeps clear of the status bar, the gesture bar and the keyboard', () => {
  root.style.setProperty('--inset-top', '24px')
  root.style.setProperty('--inset-bottom', '20px')
  const { innerWidth, innerHeight } = window
  const room = popupRoom()
  expect(room).toEqual({ left: 8, top: 32, right: innerWidth - 8, bottom: innerHeight - 28 })
  const tall = { width: 200, height: innerHeight }
  expect(keptIn(room, -40, 300, tall)).toEqual({ x: 8, y: 32 })
  expect(keptIn(room, 5000, 5000, { width: 200, height: 100 })).toEqual({
    x: innerWidth - 208,
    y: innerHeight - 128,
  })
  viewport.keyboard = 283
  expect(popupRoom().bottom).toBe(innerHeight - 291)
})

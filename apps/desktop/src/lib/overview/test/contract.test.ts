import { describe, expect, test } from 'vitest'
import { around } from '../src/layout'
import { walk, wayOf } from '../src/walk'

describe('moving among the windows', () => {
  const box = (x: number, y: number) => ({ x, y, w: 100, h: 60 })
  const boxes = [box(0, 0), box(120, 0), box(0, 80), box(400, 40)]
  test('an arrow goes to the nearest window that way and stays when there is none', () => {
    expect(wayOf('ArrowRight')).toEqual([1, 0])
    expect(wayOf('Tab')).toBeNull()
    const walked = (from: number, key: string) => walk(boxes, from, wayOf(key) ?? [0, 0])
    expect(walked(0, 'ArrowRight')).toBe(1)
    expect(walked(0, 'ArrowDown')).toBe(2)
    expect(walked(1, 'ArrowRight')).toBe(3)
    expect(walked(3, 'ArrowLeft')).toBe(1)
    expect(walked(0, 'ArrowLeft')).toBe(0)
  })
  test('the box around the windows holds every one of them', () => {
    expect(around([])).toBeNull()
    expect(around(boxes)).toEqual({ x: 0, y: 0, w: 500, h: 140 })
  })
})

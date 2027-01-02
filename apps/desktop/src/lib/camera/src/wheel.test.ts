import { describe, expect, test } from 'vitest'
import { cameraWheel, FreeScroll, WheelGesture } from './api'

type Turn = Partial<Parameters<WheelGesture['take']>[0]>
const FRAME = 16
function series(scrolls: 'zoom' | 'pan' | 'engine', ...turns: (Turn & { after?: number })[]) {
  const gesture = new WheelGesture(scrolls, new FreeScroll())
  let timeStamp = 1000
  return turns.map(({ after = FRAME, ...turn }) => {
    timeStamp += after
    return gesture.take({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, timeStamp, ...turn })
      ?.does
  })
}
const ctrlKey = true
const fling = [30, 22, 15, 9, 4, 2].map((deltaY) => ({ deltaY }))
describe('what the wheel does is settled when a gesture starts', () => {
  test('the glide of a pan goes on panning with Ctrl pressed in it', () => {
    const seen = series(
      'pan',
      ...fling,
      { deltaY: 2, ctrlKey },
      { deltaY: 1, ctrlKey },
      { deltaY: 1, ctrlKey, after: 200 },
    )
    expect(seen).toEqual([...fling.map(() => 'pan'), 'pan', 'pan', 'zoom'])
  })
  test('the glide of a zoom goes on zooming with Ctrl let go in it', () => {
    const seen = series(
      'pan',
      { deltaY: 30, ctrlKey },
      { deltaY: 20, ctrlKey },
      { deltaY: 9 },
      { deltaY: 4 },
      { deltaY: 9, after: 200 },
    )
    expect(seen).toEqual(['zoom', 'zoom', 'zoom', 'zoom', 'pan'])
  })
  test('a pinch is a gesture of its own, right after a pan and before the next', () => {
    const pinch = { deltaY: -2.5, ctrlKey }
    expect(series('pan', { deltaY: 9 }, pinch, pinch, { deltaY: 9 })).toEqual(['pan', 'zoom', 'zoom', 'pan'])
  })
  test('fingers the system says are down anew start a gesture, though the glide of the last still comes', () => {
    const free = new FreeScroll()
    const gesture = new WheelGesture('pan', free)
    const turn = (timeStamp: number, ctrlKey: boolean) =>
      gesture.take({ deltaX: 0, deltaY: 9, deltaMode: 0, ctrlKey, metaKey: false, timeStamp })?.does
    free.fingers(2)
    const seen = [turn(1000, false)]
    free.fingers(0)
    seen.push(turn(1016, true))
    free.fingers(2)
    seen.push(turn(1032, true))
    free.fingers(0)
    seen.push(turn(1048, false))
    expect(seen).toEqual(['pan', 'pan', 'zoom', 'zoom'])
  })
  test('the engine keeps its scroll to the end, and gives only what starts with Ctrl', () => {
    expect(series('engine', { deltaY: 100 }, { deltaY: 9, ctrlKey }, { deltaY: 9, ctrlKey, after: 200 })).toEqual([
      undefined,
      undefined,
      'zoom',
    ])
  })
  test('notches zoom, also in a slow turn', () => {
    expect(series('pan', { deltaY: 100 }, { deltaY: 100, after: 200 }, { deltaY: -100 })).toEqual([
      'zoom',
      'zoom',
      'zoom',
    ])
  })
})
test('a touchpad taken for a mouse goes back to where it began and pans from there', () => {
  const box = new EventTarget() as HTMLElement
  const went: string[] = []
  const unheard = cameraWheel(box, {
    scrolls: (_dx, dy) => went.push(`pan ${String(dy)}`),
    zoom: () => went.push('zoom'),
    back: () => () => went.push('back'),
  })
  const turn = (deltaY: number) => {
    const event = Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY, deltaMode: 0 })
    box.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect([turn(60), turn(60), turn(7), turn(5)]).toEqual([true, true, true, true])
  expect(went).toEqual(['zoom', 'zoom', 'back', 'pan -7', 'pan -5'])
  unheard()
  expect(turn(5)).toBe(false)
})

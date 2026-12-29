import { beforeEach, expect, test, vi } from 'vitest'
import { layer, overlays, viewport } from '../../src/lib/ui-kit/src/api'

vi.mock('../../src/lib/platform/src/api', () => ({ isMobile: true }))
const shut: string[] = []
const opens = (name: string) => layer('app', true, () => shut.push(name))
const back = () => (window as { __ordenBack?: () => boolean }).__ordenBack?.() ?? false
beforeEach(() => {
  viewport.device = 'phone'
  shut.length = 0
})
test('Back closes the layer that took the place of another one the moment it stands (lxorb/orden-issues#3303)', () => {
  expect(back()).toBe(false)
  const under = opens('under')
  for (let turn = 0; turn < 3; turn++) {
    opens('first')()
    opens('second')
    expect(back()).toBe(true)
    expect(shut.splice(0)).toEqual(['second'])
  }
  expect(back()).toBe(true)
  expect(shut).toEqual(['under'])
  under()
  expect(back()).toBe(false)
  expect(overlays.depth).toBe(0)
  expect(history.state).toBeNull()
})
test('a layer that fails to close is still what Back was for, so the app stays', () => {
  layer('app', true, () => {
    throw new Error('broken')
  })
  expect(back()).toBe(true)
  expect(back()).toBe(false)
})

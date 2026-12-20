import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writeOwed } from '../../parting/src/api'
import { arriving } from './arriving.svelte'

beforeEach(() => {
  vi.useFakeTimers()
  arriving.reset()
})
afterEach(() => {
  arriving.reset()
  vi.useRealTimers()
})
describe('waiting for the account', () => {
  test('is not up until something says so', () => {
    expect(arriving.showing).toBe(false)
  })
  test('goes up before the pass knows how much is coming', () => {
    arriving.begin()
    expect(arriving.showing).toBe(true)
    expect(arriving.total).toBe(null)
    expect(arriving.done).toBe(0)
  })
  test('takes the count once the pass has asked', () => {
    arriving.begin()
    arriving.expect(340)
    expect(arriving.total).toBe(340)
    expect(arriving.showing).toBe(true)
  })
  test('counts every note that lands', () => {
    arriving.begin()
    arriving.expect(3)
    arriving.arrived()
    arriving.arrived()
    expect(arriving.done).toBe(2)
  })
  test('goes at once when nothing is coming', () => {
    arriving.begin()
    arriving.expect(0)
    expect(arriving.showing).toBe(false)
  })
  test('goes when the pass ends', () => {
    arriving.begin()
    arriving.expect(2)
    arriving.arrived()
    arriving.settled()
    expect(arriving.showing).toBe(false)
  })
})
describe('a pass nobody is waiting on', () => {
  test('says nothing, whatever it reports', () => {
    arriving.expect(500)
    arriving.arrived()
    arriving.settled()
    expect(arriving.showing).toBe(false)
    expect(arriving.done).toBe(0)
    expect(arriving.total).toBe(null)
  })
})
describe('the way out', () => {
  test('is not offered while notes are still landing, nor when what is owed is written', () => {
    arriving.begin()
    arriving.expect(400)
    writeOwed()
    expect(arriving.stuck).toBe(false)
    for (let landed = 0; landed < 4; landed++) {
      vi.advanceTimersByTime(5000)
      arriving.arrived()
      expect(arriving.stuck).toBe(false)
    }
    expect(arriving.showing).toBe(true)
  })
  test('is offered once nothing has arrived for a while', () => {
    arriving.begin()
    arriving.expect(400)
    vi.advanceTimersByTime(6000)
    expect(arriving.stuck).toBe(true)
    expect(arriving.showing).toBe(true)
  })
  test('lets go of the app when it is taken', () => {
    arriving.begin()
    arriving.expect(400)
    vi.advanceTimersByTime(6000)
    arriving.giveUp()
    expect(arriving.showing).toBe(false)
    expect(arriving.stuck).toBe(false)
  })
  test('is withdrawn by a note that arrives late', () => {
    arriving.begin()
    arriving.expect(400)
    vi.advanceTimersByTime(6000)
    expect(arriving.stuck).toBe(true)
    arriving.arrived()
    expect(arriving.stuck).toBe(false)
  })
})
describe('the names, before the writing', () => {
  test('a listing puts rows on the tree without a body between them', () => {
    arriving.begin()
    arriving.listing(['/space/one.md', '/space/Work/two.md'])
    expect([...arriving.coming]).toEqual(['/space/one.md', '/space/Work/two.md'])
  })
  test('a row stays until the listing has caught up with it', () => {
    arriving.begin()
    arriving.expect(2)
    arriving.listing(['/space/one.md', '/space/two.md'])
    arriving.arrived()
    expect([...arriving.coming]).toEqual(['/space/one.md', '/space/two.md'])
    expect(arriving.done).toBe(1)
    arriving.prune((path) => path === '/space/one.md')
    expect([...arriving.coming]).toEqual(['/space/two.md'])
  })
  test('a note named twice is one row', () => {
    arriving.begin()
    arriving.listing(['/space/one.md'])
    arriving.listing(['/space/one.md', '/space/two.md'])
    expect(arriving.coming.size).toBe(2)
  })
  test('rows outlive the state that was waiting on them', () => {
    arriving.begin()
    arriving.expect(2)
    arriving.listing(['/space/one.md', '/space/two.md'])
    arriving.settled()
    expect(arriving.showing).toBe(false)
    expect(arriving.coming.size).toBe(2)
  })
  test('a later pass bringing a new note lists it too', () => {
    arriving.listing(['/space/late.md'])
    expect([...arriving.coming]).toEqual(['/space/late.md'])
    expect(arriving.showing).toBe(false)
  })
  test('signing out forgets what was on its way', () => {
    arriving.begin()
    arriving.listing(['/space/one.md'])
    arriving.reset()
    expect(arriving.coming.size).toBe(0)
  })
})
describe('what the pass says about itself', () => {
  test('a word while the number is unknown', () => {
    arriving.begin()
    expect(arriving.said).toBe('Syncing')
  })
  test('the count once it has one', () => {
    arriving.begin()
    arriving.expect(340)
    arriving.listing(['/space/one.md'])
    arriving.arrived()
    expect(arriving.said).toBe('1 of 340')
  })
  test('never more than it set out to bring', () => {
    arriving.begin()
    arriving.expect(1)
    arriving.arrived()
    arriving.arrived()
    expect(arriving.said).toBe('1 of 1')
  })
})
describe('signing out', () => {
  test('takes the state down and forgets the count', () => {
    arriving.begin()
    arriving.expect(340)
    arriving.arrived()
    arriving.reset()
    expect(arriving.showing).toBe(false)
    expect(arriving.done).toBe(0)
    expect(arriving.total).toBe(null)
  })
  test('stops the way out from appearing behind it', () => {
    arriving.begin()
    arriving.reset()
    vi.advanceTimersByTime(60_000)
    expect(arriving.stuck).toBe(false)
    expect(arriving.showing).toBe(false)
  })
})

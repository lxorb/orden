import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'
import { ticks } from '../../../scripts/ratchets/tick-waits'

const TICK = ['await', 'Promise.resolve()'].join(' ')
test('no test file waits on a count of awaited ticks more often than its baseline', async () => {
  expect(explain('tick-waits', await held('tick-waits'))).toBe('')
})
test('a run of awaited ticks, with only comments between, and a for, while or do loop of them are counted', () => {
  const at = (written: string) => written.replaceAll('TICK', TICK)
  expect(ticks(at('TICK\n  TICK;\n'))).toBe(1)
  expect(ticks(at('TICK\n// more\nTICK'))).toBe(1)
  expect(ticks(at('await Promise.resolve(1)\nawait void 0'))).toBe(1)
  expect(ticks(at('for (let turn = 0; turn < count(); turn++) TICK'))).toBe(1)
  expect(ticks(at('while (!seen(one)) {\n  await null\n}'))).toBe(1)
  expect(ticks(at('do {\n  TICK\n} while (!done)'))).toBe(1)
})
test('one tick, a wait on a state and ticks in a string are not', () => {
  expect(ticks(`${TICK}\nexpect(one).toBe(1)\nawait settle()`)).toBe(0)
  expect(ticks('await vi.waitFor(() => expect(one).toBe(1))')).toBe(0)
  expect(ticks(`const said = '${TICK} ${TICK}'`)).toBe(0)
})
test('nor, unseen by this ratchet: ticks with another statement or await between, svelte tick, made promises', () => {
  const unseen = [
    `${TICK}\nbutton.click()\n${TICK}`,
    `${TICK}\nawait flush()\n${TICK}`,
    `for (let turn = 0; turn < 5; turn++) {\n  check()\n  ${TICK}\n}`,
    'await tick()\nawait tick()',
    'await new Promise((done) => done(undefined))\nawait new Promise((done) => queueMicrotask(done))',
    'await Promise.resolve().then(() => undefined).then(() => undefined)',
    'await flushPromises()\nawait flushPromises()',
  ]
  expect(unseen.map(ticks)).toEqual(unseen.map(() => 0))
})

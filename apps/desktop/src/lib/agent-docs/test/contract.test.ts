import { describe, expect, test, vi } from 'vitest'
import { DocError, plan, readEdits, touchedBy, wholeText } from '../src/api'

const followed = vi.hoisted(() => [] as unknown[])
vi.mock('../../workspace/src/api', () => ({
  workspace: { fileOps: { follow: (one: unknown) => followed.push(one) } },
}))
describe('the module stands on its own', () => {
  test('the api loads without the note docs, which follow file moves only once opened', () => {
    expect(followed).toEqual([])
  })
})
describe('a note an agent reads', () => {
  test('has one revision for the same words and another for other words', () => {
    expect(wholeText('plan')).toEqual(wholeText('plan'))
    expect(wholeText('plan').rev).not.toBe(wholeText('plans').rev)
  })
  test('was touched by nobody while no agent wrote to it', () => {
    expect(touchedBy('notes/a.md')).toEqual([])
    expect(touchedBy(null)).toEqual([])
  })
})
describe('the edits an agent asks for', () => {
  test('are read from the wire and placed in the words they name', () => {
    const text = 'The plan is simple.'
    const planned = plan(readEdits([{ at: { quote: 'simple' }, replace: 'late' }]), text)
    expect(planned.edits).toEqual([{ from: 12, to: 18, insert: 'late' }])
  })
  test('are refused with a doc error when they do not say one thing', () => {
    expect(() => readEdits([])).toThrow(DocError)
    expect(() => readEdits([{ at: { end: true } }])).toThrow(DocError)
  })
  test('are refused when two change the same words', () => {
    const asked = readEdits([
      { at: { quote: 'plan' }, replace: 'idea' },
      { at: { quote: 'plan is' }, replace: 'goal was' },
    ])
    expect(() => plan(asked, 'The plan is simple.')).toThrow(DocError)
  })
})

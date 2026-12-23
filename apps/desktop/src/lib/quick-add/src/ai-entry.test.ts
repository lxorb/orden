import { describe, expect, test } from 'vitest'
import { entryFrom, entryMessages } from './ai-entry'

const SAID = 'oh man I gotta do the laundry. I can do it from tomorrow and should be done by eow at the latest.'
const TAGS = ['home', 'chores']
describe('Add with AI', () => {
  test('tells the model the day and the labels', () => {
    const [, asked] = entryMessages(SAID, TAGS, '2026-10-20', 'Europe/Berlin')
    expect(asked?.content).toBe(`Today is Tuesday, 2026-10-20, in Europe/Berlin.\nLabels: ["home","chores"]\n\n${SAID}`)
  })
  test('writes the laundry with its start, deadline, priority and known labels', () => {
    const reply =
      '```json\n{"text": "Do the laundry", "tags": ["#chores", "laundry"], "start": "2026-10-21", "deadline": "2026-10-23", "priority": 3, "note": "Household"}\n```'
    expect(entryFrom(reply, SAID, TAGS)).toEqual({
      title: 'Do the laundry',
      labels: ['chores'],
      start: '2026-10-21',
      startTime: null,
      deadline: '2026-10-23',
      deadlineTime: null,
      priority: 1,
    })
  })
  test('keeps the sentence where the reply says nothing that checks out', () => {
    const reply = '{"tags": "chores", "start": "2026-02-30", "deadline": "Friday", "priority": 9, "note": "Elsewhere"}'
    expect(entryFrom(reply, SAID, TAGS)).toEqual({ title: SAID, labels: [] })
  })
  test('throws on a reply that is not JSON', () => {
    expect(() => entryFrom('Sure! Here is your task.', SAID, TAGS)).toThrow()
  })
})

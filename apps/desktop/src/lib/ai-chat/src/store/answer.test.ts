import { expect, test } from 'vitest'
import { type Answer, type AnswerEvent, isLive, nextAnswer } from './answer'

const sent = { text: 'Why do herons stand?', attachments: [] }
const events: AnswerEvent[] = [
  { type: 'begin', stopper: new AbortController(), sent, follows: true },
  { type: 'claimed' },
  { type: 'asked' },
  { type: 'lost' },
  { type: 'steer', text: 'Shorter' },
  { type: 'steered', text: 'Shorter' },
  { type: 'end', until: null },
  { type: 'end', until: 7 },
  { type: 'wait' },
  { type: 'unwait' },
  { type: 'forget' },
]
const keyOf = (one: Answer | undefined) =>
  JSON.stringify(one, (name, value: unknown) => (name === 'stopper' ? undefined : value))
test('every step from every state of an answer holds to its rules', () => {
  const seen = new Map<string, Answer | undefined>([[keyOf(undefined), undefined]])
  for (const [, was] of seen) {
    for (const event of events) {
      const now = nextAnswer(was, event)
      const said = `${keyOf(was)} ${event.type}`
      if (isLive(was)) {
        expect(isLive(now), said).toBe(event.type !== 'end')
        if (isLive(now)) {
          expect(now.stopper, said).toBe(was.stopper)
          expect(now.lost, said).toBe(was.lost || event.type === 'lost')
          expect(now.sent, said).toBe(event.type === 'asked' ? null : was.sent)
          expect(now.at, said).toBe(event.type === 'claimed' ? 'answering' : was.at)
          expect(now.steering.length - was.steering.length, said).toBe(
            event.type === 'steer' ? 1 : event.type === 'steered' && was.steering.length ? -1 : 0,
          )
        } else expect(now?.until, said).toBe(event.type === 'end' && event.until !== null ? event.until : undefined)
      } else {
        expect(isLive(now), said).toBe(event.type === 'begin')
        if (now && !isLive(now)) expect(now.until, said).toBe(was?.until)
        if (event.type === 'forget') expect(now, said).toBeUndefined()
        if (was && event.type === 'wait') expect(now?.at, said).toBe('waiting')
        if (event.type !== 'wait' && event.type !== 'begin' && was?.at === 'limited' && now)
          expect(now.at, said).toBe('limited')
      }
      if (!isLive(now) || now.steering.length < 3) seen.set(keyOf(now), now)
    }
  }
  expect([...seen.values()].map((one) => one?.at)).toEqual(
    expect.arrayContaining([undefined, 'claiming', 'answering', 'limited', 'waiting']),
  )
})

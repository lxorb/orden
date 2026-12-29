import { expect, test } from 'vitest'

const { openCodeSessions } = await import('./sessions.svelte')
test('a chat from before the OpenCode switch, with no session, is an earlier chat; one answered by OpenCode is not (#2470)', () => {
  const since = openCodeSessions.since()
  expect(openCodeSessions.since()).toBe(since)
  expect(openCodeSessions.earlier({ id: 'old', updated: since - 1000 })).toBe(true)
  openCodeSessions.set('kept', 'ses_1')
  expect(openCodeSessions.of('kept')).toBe('ses_1')
  expect(openCodeSessions.earlier({ id: 'kept', updated: since - 1000 })).toBe(false)
  expect(openCodeSessions.earlier({ id: 'new', updated: since + 1000 })).toBe(false)
  expect(JSON.parse(localStorage.getItem('orden:opencode-sessions') ?? '{}')).toEqual({ kept: 'ses_1' })
})
test('what a session was told last is kept with it in one write, goes with it, and is dropped without it (lxorb/orden-issues#3350)', () => {
  const saved = () => JSON.parse(localStorage.getItem('orden:opencode-sessions') ?? '{}') as object
  openCodeSessions.set('a', 'ses_a', 'turn')
  expect(saved()).toMatchObject({ a: 'ses_a', 'a:told': 'turn' })
  openCodeSessions.set('a', 'ses_a')
  expect(openCodeSessions.told('a')).toBeUndefined()
  openCodeSessions.set('a', 'ses_a', 'turn')
  openCodeSessions.forget('a')
  expect(saved()).toEqual({})
  localStorage.setItem('orden:opencode-sessions', JSON.stringify({ c: 'ses_c', 'lost:told': 'turn' }))
  openCodeSessions.set('b', 'ses_b')
  expect(saved()).toEqual({ c: 'ses_c', b: 'ses_b' })
})

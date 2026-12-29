import { expect, test } from 'vitest'
import {
  type Answers,
  continuesOn,
  keyKindOf,
  matching,
  offersApiKey,
  onLinux,
  type Reach,
  type Step,
  stepAfter,
  STEPS,
  typedName,
} from './flow'
import { progressIn } from './kept'

function walk(given: Partial<Answers> = {}, at: Partial<Reach> = {}): Step[] {
  const answers = { heard: null, browser: null, notes: null, code: null, ...given }
  const reach = { signedIn: false, importable: () => true, signIns: true, mcpFound: true, linux: false, ...at }
  const seen = [stepAfter(null, answers, reach)]
  while (seen.at(-1) !== 'welcome') seen.push(stepAfter(seen.at(-1) ?? null, answers, reach))
  return seen
}
const without = (...left: Step[]) => STEPS.filter((step) => !left.includes(step))
test('the setup walks every step in order, and leaves out only one that has nothing to ask or to offer here', () => {
  const chrome = { browser: 'chrome' }
  expect(walk(chrome)).toEqual(STEPS)
  expect(walk()).toEqual(without('import'))
  expect(walk(chrome, { importable: () => false })).toEqual(without('import'))
  expect(walk(chrome, { signedIn: true })).toEqual(without('account'))
  expect(walk(chrome, { linux: true })).toEqual(without('code'))
  expect(walk(chrome, { mcpFound: false })).toEqual(without('mcp'))
  expect(walk({ ...chrome, code: 'no' }, { signIns: false })).toEqual(without('ai'))
  for (const code of ['yes', null] as const) expect(walk({ ...chrome, code }, { signIns: false })).toEqual(STEPS)
  expect([offersApiKey('no'), offersApiKey('yes'), offersApiKey(null)]).toEqual([false, true, true])
})
test('Linux is the Linux app, or a browser on a Linux computer, and never an Android that says Linux', () => {
  const LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'
  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36'
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/605.1.15'
  expect(onLinux('linux', null)).toBe(true)
  expect(onLinux(null, { userAgent: LINUX })).toBe(true)
  for (const native of ['android', 'ios', 'windows', 'macos']) expect(onLinux(native, { userAgent: LINUX })).toBe(false)
  for (const userAgent of [ANDROID, MAC]) expect(onLinux(null, { userAgent })).toBe(false)
  expect(onLinux(null, { userAgent: LINUX, touchPoints: 5, coarse: true })).toBe(false)
  expect(onLinux(null, { userAgent: LINUX, platform: 'Android' })).toBe(false)
  expect(onLinux(null, null)).toBe(false)
})
test('a handheld goes on on a MacBook when Apple made it, and on a computer otherwise', () => {
  for (const named of ['iPhone', 'iPad', 'iOS browser']) expect(continuesOn('phone', named)).toBe('MacBook')
  expect(continuesOn('tablet', 'Android browser')).toBe('computer')
  expect(continuesOn('desktop', 'Mac desktop')).toBeNull()
})
test('a pasted key goes to the maker it belongs to', () => {
  const rest = 'a'.repeat(30)
  expect(['sk-ant-', 'sk-proj-', 'AIza', 'gsk_'].map((start) => keyKindOf(start + rest))).toEqual([
    'anthropic',
    'openai',
    'gemini',
    null,
  ])
  expect(keyKindOf('sk-short')).toBeNull()
})
test('a list is searched by any part of a name, and what is not in it is named as typed', () => {
  const list = [{ name: 'Chrome' }, { name: 'Firefox' }]
  expect(matching(list, ' FOX ')).toEqual([{ name: 'Firefox' }])
  expect(matching(list, '  ')).toEqual(list)
  expect(typedName('  netscape navigator ')).toBe('Netscape Navigator')
})
test('of a kept setup, the steps and answers that can be read are taken, and nothing where there is no step', () => {
  expect(
    progressIn({
      trail: ['account', 'nowhere', 'ai'],
      answers: { heard: 'a word of mine', browser: 4, notes: 'bear', code: 'maybe' },
    }),
  ).toEqual({
    trail: ['account', 'ai'],
    answers: { heard: null, browser: null, notes: 'bear', code: null },
    signedIn: false,
  })
  for (const none of ['done', null, { trail: ['nowhere'] }]) expect(progressIn(none)).toBeNull()
})

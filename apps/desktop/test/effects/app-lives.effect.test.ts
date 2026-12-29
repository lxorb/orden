import { globSync, readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { appStarts } from '../app-lives'
import { after, settle } from './settle'

test('an app that was started again does, hears and writes nothing any more (lxorb/orden-issues#3319)', async () => {
  const { workspace } = await appStarts()
  await workspace.restore()
  const late = vi.fn()
  const again = () => {
    late()
    after(1, again)
  }
  again()
  window.addEventListener('focus', late)
  new BroadcastChannel('late').onmessage = late
  void import('../look').then(() => {
    late()
    window.addEventListener('blur', late)
  })
  await appStarts(() => late.mockClear())
  localStorage.setItem('orden:workspace', 'of the next')
  workspace.persist()
  window.dispatchEvent(new Event('focus'))
  window.dispatchEvent(new Event('blur'))
  new BroadcastChannel('late').postMessage('said')
  await settle()
  expect(late).not.toHaveBeenCalled()
  expect(localStorage.getItem('orden:workspace')).toBe('of the next')
})
test('every test that starts the app again stops it first', () => {
  const again = globSync('{src,test}/**/*.test.ts').filter((path) => {
    const text = readFileSync(path, 'utf8')
    return /\b(?:workspace|ws)\.restore\(\)/.test(text) && /(?<!await appStops\(\)\s+)vi\.resetModules\(\)/.test(text)
  })
  expect(again).toEqual([])
})

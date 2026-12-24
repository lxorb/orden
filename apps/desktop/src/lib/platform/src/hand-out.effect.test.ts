import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../test/effects/settle'

interface Handed {
  name: string
  mime: string
  text: string
}
let handed: Handed[] = []
let takes = true
const answered = (saved: boolean) =>
  (window as unknown as { __ordenHandedOut: (saved: boolean) => void }).__ordenHandedOut(saved)
const until = (count: number) => vi.waitFor(() => expect(handed.length).toBeGreaterThanOrEqual(count))
const handing = () => import('./hand-out')
beforeEach(() => {
  vi.resetModules()
  handed = []
  takes = true
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () =>
      setTimeout(() => (window as unknown as { __ordenFrame: (word: string) => void }).__ordenFrame('word'), 0),
    handOut: (said: string, name: string, mime: string, base64: string) => {
      if (said !== 'word' || !takes) return false
      const text = new TextDecoder().decode(Uint8Array.from(atob(base64), (one) => one.charCodeAt(0)))
      handed.push({ name, mime, text })
      return true
    },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
test('a file is handed to the phone whole, and saved once the phone says so', async () => {
  const { handOut } = await handing()
  const saving = handOut('Trip.md', new Blob(['# Trip ü'], { type: 'text/markdown' }))
  await until(1)
  expect(handed).toEqual([{ name: 'Trip.md', mime: 'text/markdown', text: '# Trip ü' }])
  answered(true)
  expect(await saving).toBe(true)
})
test('a save screen left without saving is not saved', async () => {
  const { handOut } = await handing()
  const saving = handOut('Trip.md', new Blob(['x']))
  await until(1)
  expect(handed[0]?.mime).toBe('application/octet-stream')
  answered(false)
  expect(await saving).toBe(false)
})
test('a phone that takes nothing, or says no word, is an error and not a save the person left', async () => {
  takes = false
  const { handOut } = await handing()
  await expect(handOut('Trip.md', new Blob(['x']))).rejects.toThrow('try again')
  vi.resetModules()
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => undefined,
    handOut: () => true,
    printOut: () => true,
  })
  vi.useFakeTimers()
  const { handOut: again, printOut } = await handing()
  const asked = Promise.allSettled([again('Trip.md', new Blob(['x'])), printOut('<p>x</p>')])
  await elapse(5000)
  vi.useRealTimers()
  expect((await asked).map((one) => one.status)).toEqual(['rejected', 'rejected'])
})
test('two files at once wait their turn for the one save screen', async () => {
  const { handOut } = await handing()
  const first = handOut('One.txt', new Blob(['1']))
  const second = handOut('Two.txt', new Blob(['2']))
  await until(1)
  await settle()
  expect(handed.map((one) => one.name)).toEqual(['One.txt'])
  answered(true)
  expect(await first).toBe(true)
  await until(2)
  expect(handed.map((one) => one.name)).toEqual(['One.txt', 'Two.txt'])
  answered(true)
  expect(await second).toBe(true)
})
test('with no way to hand a file out, nothing is handed and the caller keeps its own way', async () => {
  vi.stubGlobal('__ORDEN_SYSTEM__', undefined)
  const { handOut } = await handing()
  const { handsOut } = await import('./mobile-bridge')
  expect(handsOut()).toBe(false)
  expect(await handOut('Trip.md', new Blob(['x']))).toBeNull()
})
test('a pressed download link is handed to the phone under its own name', async () => {
  const { catchDownloads } = await handing()
  catchDownloads()
  const link = document.body.appendChild(document.createElement('a'))
  link.href = `data:text/plain;base64,${btoa('kestrel')}`
  link.download = 'Kestrel.txt'
  const pressed = new MouseEvent('click', { bubbles: true, cancelable: true })
  link.dispatchEvent(pressed)
  expect(pressed.defaultPrevented).toBe(true)
  await until(1)
  expect(handed).toEqual([{ name: 'Kestrel.txt', mime: 'text/plain', text: 'kestrel' }])
  answered(true)
})
test('a link that downloads nothing is left to the page', async () => {
  const { catchDownloads } = await handing()
  catchDownloads()
  const link = document.body.appendChild(document.createElement('a'))
  link.href = '#here'
  const pressed = new MouseEvent('click', { bubbles: true, cancelable: true })
  link.dispatchEvent(pressed)
  expect(pressed.defaultPrevented).toBe(false)
})

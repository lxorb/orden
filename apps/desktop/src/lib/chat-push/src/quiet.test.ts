import { pushQuietOf } from '@orden/chats/push'
import { expect, onTestFinished, test, vi } from 'vitest'
import { tellQuiet } from './quiet'

const QUIET = { hours: { days: [1, 2, 3, 4, 5], from: 540, to: 1080 }, dndUntil: 5000, previews: false, sound: true }
test('the phone is handed the hours, do not disturb, previews and sound as the contract reads them, once it has said its word', async () => {
  const told: [string, unknown][] = []
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => undefined,
    pushQuiet: (word: string, json: string) => told.push([word, pushQuietOf(JSON.parse(json))]),
  })
  onTestFinished(() => void vi.unstubAllGlobals())
  tellQuiet(QUIET)
  expect(told).toEqual([])
  ;(window as unknown as { __ordenFrame: (word: string) => void }).__ordenFrame('word')
  await vi.waitFor(() => expect(told).toEqual([['word', QUIET]]))
})

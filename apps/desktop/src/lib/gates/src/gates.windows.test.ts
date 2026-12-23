import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

type Heard = (event: { key: string | null }) => void
const heard: Heard[] = []
beforeEach(() => {
  heard.length = 0
  vi.resetModules()
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: Heard) => {
      if (type === 'storage') heard.push(listener)
    },
  })
})
const told = (key: string) => {
  for (const listener of heard) listener({ key })
}
describe('note types and experimental switches, across windows', () => {
  test('changed in another window are the ones this window builds on', async () => {
    const { hiddenKinds, KINDS_KEY } = await import('./api')
    hiddenKinds.restore()
    localStorage.setItem(KINDS_KEY, JSON.stringify(['experimental', 'canvas']))
    told(KINDS_KEY)
    expect(hiddenKinds.hidden).toEqual(['experimental', 'canvas'])
  })
  test('stay switched when this window switches another before it has heard', async () => {
    const { KINDS_KEY, setKind } = await import('./api')
    localStorage.setItem(KINDS_KEY, JSON.stringify(['canvas']))
    setKind('pages', false)
    expect(JSON.parse(localStorage.getItem(KINDS_KEY) ?? '[]')).toEqual(['canvas', 'pages'])
  })
})

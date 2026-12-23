import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { chooseFiles } from '../../ui-controls/src/api'
import { trackingMenu } from '../src/api'

vi.mock('../../ui-controls/src/api', () => ({ chooseFiles: vi.fn() }))
test('Import says how it went: that the file holds no time, or how much came in', async () => {
  const said: string[] = []
  providePort('shell.notice', { say: (words) => said.push(words) })
  const entry = trackingMenu().find((one) => one?.label === 'Import')
  const picks = async (text: string) => {
    vi.mocked(chooseFiles).mockResolvedValue([new File([text], 'Time.json')])
    const before = said.length
    entry?.run()
    await vi.waitFor(() => expect(said.length).toBe(before + 1))
  }
  await picks('no time in here')
  await picks('{"format":"orden-time","version":1,"records":[]}')
  expect(said).toEqual(['Time.json holds no time', 'Imported 0 entries'])
})

import { NEVER_OVER } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import '../../theme-ports'
import { READER } from '../../automation/src/api'

vi.stubGlobal('localStorage', memoryStorage())
const { readSetting } = await import('./settings')
test.each([
  ['theme', 'default'],
  ['scheme', 'system'],
  ['accent', expect.any(String)],
  ['spellcheck', true],
  ['line_numbers', false],
  ['close_brackets', expect.any(Boolean)],
  ['vim', false],
  ['width', expect.any(Number)],
  ['line_height', expect.any(Number)],
])('the short name %s is a setting that Settings declares', async (key, value) => {
  const read = await readSetting({ verb: 'read_setting', args: { key }, caller: READER, over: NEVER_OVER })
  expect(read).toMatchObject({ status: 'ok', result: { key, value } })
})

import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { FILE_COMMANDS } from '../internal/roots'
import { webInvoke } from './commands'

test.each([...FILE_COMMANDS])('the browser answers %s, as every command on the files of a space', async (command) => {
  const said = await webInvoke(command, {}).then(
    () => '',
    (error: unknown) => String(error),
  )
  expect(said).not.toContain('is not available in the browser')
})

import '../../src/lib/sync-ports'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'
import { account } from '../../src/lib/accounts/src/api'
import { syncPane } from '../../src/lib/settings/src/sync-pane'
import SyncPane from '../../src/lib/settings/src/SyncPane.svelte'
import { syncTrouble } from '../../src/lib/sync-client/src/api'
import { connectFake } from '../../src/lib/sync-client/test/fake-engine.svelte'
import { sync } from '../../src/lib/sync-store/src/api'
import { workspace } from '../../src/lib/workspace/src/api'

afterEach(() => {
  account.user = null
  sync.light.status = 'off'
  syncTrouble.forget()
})
test('lists the notes that wait for the reader, and opens the one pressed', async () => {
  const opened = vi.spyOn(workspace, 'open').mockResolvedValue(undefined)
  const side = (device: string) => ({ device, at: 1, excerpt: { text: 'noon', marks: [] } })
  const mine = side('Laptop')
  const fake = connectFake([{ id: 'Plan', path: '/space/Plan.md', name: 'Plan', mine, theirs: side('Phone') }])
  const shown = mount(SyncPane, { target: document.body })
  onTestFinished(async () => {
    fake.stop()
    await unmount(shown)
  })
  account.user = { id: 'me', email: 'me@example.com', name: null }
  flushSync()
  document.querySelector<HTMLButtonElement>('.held')?.click()
  await vi.waitFor(() => expect(opened).toHaveBeenCalledWith('/space/Plan.md'))
})
test('says what went wrong last, and that it is offline', () => {
  account.user = { id: 'me', email: 'me@example.com', name: null }
  sync.light.status = 'idle'
  syncTrouble.show('No room on the account for photo.png')
  expect(syncPane().groups[0]?.caption?.text).toBe('No room on the account for photo.png.')
  sync.light.status = 'offline'
  expect(syncPane().groups[0]?.caption?.text).toMatch(/^Offline/)
})

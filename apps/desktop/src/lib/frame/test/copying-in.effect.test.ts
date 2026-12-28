import { providePort } from '@orden/contracts'
import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { loadCopyingIn } from '../src/api'

const GB = 1024 ** 3
let now = { checking: false, done: 1.2 * GB, all: 2.4 * GB }
providePort('backend.web', {
  invoke: <T>(command: string) => Promise.resolve((command === 'copied_so_far' ? now : null) as T),
})

test('a copy says how much of all is done, and then that it is checked', async () => {
  const drawn = mount((await loadCopyingIn()).default, { target: document.body })
  const said = () => [...document.querySelectorAll('p')].map((one) => one.textContent)
  const share = () => document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')
  await vi.waitFor(() => expect(said()).toEqual(['Copying your notes', '1.2 of 2.4 GB']))
  expect(share()).toBe('50')
  now = { checking: true, done: 300 * 1024 ** 2, all: 2.4 * GB }
  await vi.waitFor(() => expect(said()).toEqual(['Checking the copy', '300 MB of 2.4 GB']))
  await unmount(drawn)
})

import { mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { sharedWithYou } from '../../sharing/src/api'
import { loadSpaceMenu } from './api'

const item = (id: string, path: string, folder = false) => ({
  id,
  path,
  name: path,
  role: 'read' as const,
  folder,
  updatedAt: 1,
  owner: { name: 'Emil' },
  space: { id: 'space-1', name: 'Plans' },
})

test('what others shared is named without the ending of its file, a folder by its whole name', async () => {
  sharedWithYou.items = [item('a', 'Talk.chat'), item('b', 'Board.canvas'), item('c', 'Year.base', true)]
  const { default: SpaceMenu } = await loadSpaceMenu()
  const target = document.body.appendChild(document.createElement('div'))
  const shown = mount(SpaceMenu, { target, props: { close: () => undefined } })
  await settle()
  const held = [...target.querySelectorAll('.held .orden-row-label')].map((one) => one.textContent.trim())
  await unmount(shown)
  target.remove()
  sharedWithYou.items = []
  expect(held).toEqual(['Talk', 'Board', 'Year.base'])
})

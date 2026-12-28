import { type Base, readBase } from '@orden/bases'
import { HERE } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import { kitFor } from './kit'
import { LiveView } from './live.svelte'
import ViewHead from './ViewHead.svelte'

test('a name typed into a panel is kept when a press elsewhere closes the panel', async () => {
  let file = readBase('views: [{ type: table, order: [note.status] }]')
  const live = new LiveView({
    from: HERE,
    scope: null,
    load: () => Promise.resolve(file),
    change: (edit: (base: Base) => Base | null) => {
      file = edit(file) ?? file
      return Promise.resolve(true)
    },
  })
  await live.reload()
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(ViewHead, {
    target,
    props: { kit: kitFor(live, null, false), title: 'T', onadd: () => undefined } as never,
  })
  live.panel = { kind: 'name', column: 'note.status' }
  flushSync()
  const field = document.querySelector<HTMLInputElement>('.pop input')
  if (!field) throw new Error('no field')
  field.value = 'State'
  live.panel = null
  flushSync()
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await Promise.resolve()
  await Promise.resolve()
  expect(field.isConnected).toBe(true)
  expect(file.properties.status?.displayName).toBe('State')
  void unmount(shown)
  target.remove()
})

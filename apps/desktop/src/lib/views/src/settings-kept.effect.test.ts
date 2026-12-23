import { type Base, readBase } from '@orden/bases'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import { type BaseEdit, LiveView } from './live.svelte'
import ViewSettings from './ViewSettings.svelte'

test('a switch of a view says the same to the file as it shows on the screen', async () => {
  let file = readBase('views: [{ type: kanban, groupBy: { property: note.status, direction: ASC } }]')
  const live = new LiveView({
    scope: null,
    load: () => Promise.resolve(file),
    change: async (edit: (base: Base) => Base | null) => {
      await Promise.resolve()
      file = edit(file) ?? file
      return true
    },
  })
  await live.reload()
  const target = document.createElement('div')
  document.body.append(target)
  let written: Promise<unknown> = Promise.resolve()
  const change = (edit: BaseEdit) => (written = live.change(edit))
  const kit = { live, change, spec: { builtin: 'x' }, writable: true }
  const shown = mount(ViewSettings, { target, props: { kit, more: () => [] } as never })
  try {
    for (const one of target.querySelectorAll<HTMLElement>('[aria-label="Ascending"], .settings > [role="switch"]')) {
      one.click()
      flushSync()
      await written
    }
    const [view] = file.views
    expect(view?.groupBy?.direction).toBe('DESC')
    expect(view?.orden).toMatchObject({ colourColumns: false, hideEmpty: true })
  } finally {
    void unmount(shown)
    target.remove()
  }
})

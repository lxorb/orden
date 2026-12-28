import { type Base, readBase } from '@orden/bases'
import { HERE } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { kitFor } from './kit'
import { LiveView } from './live.svelte'
import ViewSettings from './ViewSettings.svelte'

test('a switch of a view says the same to the file as it shows on the screen', async () => {
  let file = readBase('views: [{ type: kanban, groupBy: { property: note.status, direction: ASC } }]')
  const live = new LiveView({
    from: HERE,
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
  const kit = kitFor(live, null, false)
  const shown = mount(ViewSettings, { target, props: { kit, more: () => [] } })
  try {
    for (const one of target.querySelectorAll<HTMLElement>('[aria-label="Ascending"], .settings > [role="switch"]')) {
      one.click()
      flushSync()
    }
    await vi.waitFor(() => {
      expect(file.views[0]?.orden).toMatchObject({ colourColumns: false, hideEmpty: true })
      expect(file.views[0]?.groupBy?.direction).toBe('DESC')
    })
  } finally {
    void unmount(shown)
    target.remove()
  }
})

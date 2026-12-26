import { describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { frontTakes } from '../../ui-kit/src/api'

const { appMenuRows } = await import('./api')
const { describeMenuBar, flatten } = await import('./native-menu')
const { followDescribed } = await import('./native-menu-bar.svelte')
const { workspace } = await import('../../workspace/src/api')
const context = () => ({ palette: () => undefined, fullscreen: () => undefined })
describe('the menu bar', () => {
  test('follows the right sidebar and the full window, which it shows checked', async () => {
    workspace.changeSpaces(() => [{ id: 's', name: 'space', root: '/space' }])
    workspace.activeSpaceId = 's'
    workspace.openBlank('A note', '# A\n')
    const seen: Record<string, boolean | undefined>[] = []
    const stop = followDescribed(await appMenuRows(), context, (described) => {
      const items = flatten(described.entries).flatMap((one) =>
        one.kind === 'item' ? [[one.text.toLowerCase(), one.checked] as const] : [],
      )
      seen.push(Object.fromEntries(items))
    })
    flushSync()
    expect(seen.at(-1)?.['right sidebar']).toBe(false)
    workspace.showPanel('outline')
    flushSync()
    expect(seen.at(-1)?.['right sidebar']).toBe(true)
    workspace.panes.fills = workspace.panes.focusedId
    flushSync()
    expect(seen.at(-1)?.['full window']).toBe(true)
    stop()
  })
  test('is chosen from by a person: what a row opens takes the keyboard from the field in use', () => {
    const taken = vi.fn()
    const row = { label: 'Here', run: () => frontTakes({ focus: taken }) }
    const { runs } = describeMenuBar({
      prefix: '',
      groups: [{ id: 'go', label: 'Go', rows: [row] }],
      settings: row,
      windowRows: [],
      keyFor: () => null,
      isWindowCommand: () => true,
    })
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    row.run()
    expect(taken).not.toHaveBeenCalled()
    runs.get('go.Here')?.()
    expect(taken).toHaveBeenCalledOnce()
    field.remove()
  })
})

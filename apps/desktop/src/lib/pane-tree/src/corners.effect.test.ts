import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: () => Promise.resolve(undefined),
}))
vi.mock('../../surfaces/src/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../surfaces/src/api')>()
  const counted = () => import('../test/Counted.svelte').then((one) => one.default)
  return { ...real, tabSurfaces: { ...real.tabSurfaces, terminal: counted, web: counted } }
})
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { workspace } = await import('../../workspace/src/api')
const { paneCorners, viewport } = await import('../../ui-kit/src/api')
const PaneTree = (await import('./PaneTree.svelte')).default
let shown: ReturnType<typeof mount> | null = null
afterEach(() => {
  if (shown) void unmount(shown, { outro: false })
  shown = null
  paneCorners.draw = null
  document.body.replaceChildren()
  workspace.panes.collapse()
  workspace.tabs = []
})
function besideKept(paneId: string): string[] {
  flushSync()
  const card = document.querySelector(`[data-pane="${paneId}"] .card`)
  return [...(card?.children ?? [])].filter((one) => !one.matches('[data-kept]')).map((one) => one.localName)
}
test('what is drawn in the corners of a pane is never over a web page, whichever tab was in front before', async () => {
  viewport.device = 'desktop'
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  paneCorners.draw = createRawSnippet(() => ({ render: () => '<footer></footer>' }))
  const shell = workspace.openUnsaved(
    'terminal',
    JSON.stringify({ shell: 'bash', folder: null, key: 'kept' }),
    'Shell',
  ).id
  workspace.openWebsite()
  const page = workspace.active!.id
  const left = workspace.panes.focusedId
  shown = mount(PaneTree, { target: document.body, props: { frame: workspace.panes.frame } })
  workspace.activate(shell)
  await vi.waitFor(() => expect(besideKept(left)).toEqual(['footer']))
  workspace.activate(page)
  await vi.waitFor(() => expect(besideKept(left)).toEqual([]))
  workspace.activate(shell)
  await vi.waitFor(() => expect(besideKept(left)).toEqual(['footer']))
})

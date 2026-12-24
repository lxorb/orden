import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('../../collab/src/api', () => ({ rooms: { present: {}, following: null } }))
const { workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const Sidebar = (await import('./Sidebar.svelte')).default
await (await import('../../../../test/sidebar-parts')).registerSidebarParts()
HTMLElement.prototype.scrollIntoView = () => undefined
const LOADED = { timeout: 10_000 }
const heads = (title: string) => `# ${title}\n\n## One\n\n## Two\n\n## Three\n`
const gone: (() => void)[] = []
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.tabs = []
  workspace.changeSpaces(() => [
    { id: 's', name: 'Space', root: '/space' },
    { id: 't', name: 'Two', root: '/two' },
  ])
  workspace.activeSpaceId = 's'
})
afterEach(() => {
  for (const one of gone.splice(0)) one()
  workspace.panel = null
  workspace.rightPanel = null
})
function drawn(side: 'left' | 'right' = 'right') {
  const into = document.body.appendChild(document.createElement('div'))
  const shown = mount(Sidebar, { target: into, props: { side } })
  gone.push(() => {
    void unmount(shown)
    into.remove()
  })
  return into
}
const labels = (into: HTMLElement) =>
  [...into.querySelectorAll('.heading .orden-row-label')].map((one) => one.textContent)
test('a note switched to rewrites the direction of no outline row it shares with the last one', async () => {
  workspace.openBlank('A', heads('Kestrel'))
  workspace.rightPanel = 'outline'
  const into = drawn()
  await vi.waitFor(() => expect(labels(into)).toEqual(['Kestrel', 'One', 'Two', 'Three']), LOADED)
  const rewritten: (string | null)[] = []
  const watch = new MutationObserver((list) => rewritten.push(...list.map((one) => one.target.textContent)))
  watch.observe(into, { subtree: true, attributes: true, attributeFilter: ['dir'] })
  workspace.openBlank('B', heads('Merlin'))
  await vi.waitFor(() => expect(labels(into)).toEqual(['Merlin', 'One', 'Two', 'Three']), LOADED)
  flushSync()
  await Promise.resolve()
  watch.disconnect()
  expect(rewritten.filter((one) => one !== 'Merlin')).toEqual([])
})
test('a heading written with a link, marks, code or escapes is named by its words', async () => {
  workspace.openBlank(
    'Gym',
    '# 3a. [Lateral Raise Machine](https://example.com/raise)\n\n## A **bold** `code` \\*star\\*\n',
  )
  workspace.rightPanel = 'outline'
  const into = drawn()
  await vi.waitFor(() => expect(labels(into)).toEqual(['3a. Lateral Raise Machine', 'A bold code *star*']), LOADED)
})
test('a space switched to moves a panel of the space, and never the scratchpad beside it', async () => {
  const { shown: pad } = await import('../../scratchpad/src/api')
  workspace.panel = 'tree'
  pad.on = true
  const right = drawn('right')
  const left = drawn('left')
  flushSync()
  const moved = vi.spyOn(Element.prototype, 'animate')
  const body = right.querySelector('.stack > .body')
  workspace.activeSpaceId = 't'
  flushSync()
  const stacks = moved.mock.contexts
  expect(stacks).not.toContain(right.querySelector('.stack'))
  expect(stacks.filter((one) => one === left.querySelector('.stack'))).toHaveLength(1)
  expect(right.querySelector('.stack > .body')).toBe(body)
  moved.mockRestore()
  pad.on = false
})
test('a side keeps each view it opened, hidden, so switching back finds the same view where it was left (#2505)', async () => {
  workspace.openBlank('Kept', heads('Kestrel'))
  workspace.rightPanel = 'outline'
  const into = drawn()
  const body = (panel: string) => into.querySelector<HTMLElement>(`.body[data-panel="${panel}"]`)
  await vi.waitFor(() => expect(body('outline')?.hidden).toBe(false), LOADED)
  const outline = body('outline')
  if (!outline) throw new Error('no outline')
  outline.scrollTop = 120
  outline.dispatchEvent(new Event('scroll'))
  workspace.rightPanel = 'links'
  flushSync()
  await vi.waitFor(() => expect(body('links')?.hidden).toBe(false), LOADED)
  expect(outline.isConnected).toBe(true)
  expect(outline.hidden).toBe(true)
  expect(outline.inert).toBe(true)
  outline.scrollTop = 0
  workspace.rightPanel = 'outline'
  flushSync()
  expect(body('outline')).toBe(outline)
  expect(outline.hidden).toBe(false)
  expect(outline.scrollTop).toBe(120)
  expect(body('links')?.hidden).toBe(true)
})
test('the Links panel remembers whether it shows a list or a graph, in a sidebar made anew (#2505)', async () => {
  workspace.openBlank('Linked', heads('Kestrel'))
  workspace.rightPanel = 'links'
  const pressed = (into: HTMLElement) => into.querySelector('button[aria-label="Graph"]')?.getAttribute('aria-pressed')
  const first = drawn()
  await vi.waitFor(() => expect(pressed(first)).toBe('false'), LOADED)
  first.querySelector<HTMLButtonElement>('button[aria-label="Graph"]')?.click()
  flushSync()
  expect(pressed(first)).toBe('true')
  gone.pop()?.()
  const again = drawn()
  await vi.waitFor(() => expect(pressed(again)).toBe('true'), LOADED)
  localStorage.removeItem('orden:links-graph')
})

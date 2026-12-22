import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { providePort, registerSettingsPart } from '@orden/contracts'

const SettingsPanel = (await import('../../src/lib/settings/src/SettingsPanel.svelte')).default
const { settings } = await import('../../src/lib/settings/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')

providePort('settings.window', settings)
Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel: () => undefined }) as unknown as Animation
let shown: ReturnType<typeof mount> | undefined
const gone: (() => void)[] = []
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  for (const off of gone.splice(0)) off()
  document.body.replaceChildren()
})
function part(title: string, order: number) {
  gone.push(
    registerSettingsPart({
      section: 'space',
      title,
      card: true,
      order,
      shown: () => true,
      load: () =>
        Promise.resolve({
          show: (target) => {
            ;(target as HTMLElement).textContent = `${title} part`
            return () => undefined
          },
        }),
    }),
  )
}
async function open() {
  workspace.changeSpaces(() => [{ id: 's', name: 'Plans', root: '/s/Plans' }] as typeof workspace.spaces)
  settings.space = '/s/Plans'
  settings.section = 'space'
  settings.listing = false
  shown = mount(SettingsPanel, { target: document.body })
  flushSync()
  await vi.waitFor(() => {
    flushSync()
    expect(document.querySelector('[role="region"][aria-label="Settings"] .pane .part')).not.toBeNull()
  })
  return document.querySelector<HTMLElement>('[role="region"][aria-label="Settings"] .pane')
}
test('the space section is headed by the space and shows its parts in their order', async () => {
  part('Places', 1)
  const pane = await open()
  await vi.waitFor(() => {
    flushSync()
    expect(pane?.querySelectorAll('.part')).toHaveLength(2)
    expect(pane?.querySelector('.part button[aria-label="Edit name"]')).not.toBeNull()
    expect(pane?.querySelectorAll('.part')[1]?.textContent).toBe('Places part')
  })
  expect(pane?.querySelector('h2')?.textContent).toBe('Plans')
  expect([...(pane?.querySelectorAll('h3') ?? [])].map((one) => one.textContent)).toEqual(['Places'])
})
test('with only the General part, the space section shows that and no agent instructions', async () => {
  const pane = await open()
  expect(pane?.querySelectorAll('.part')).toHaveLength(1)
  expect(pane?.querySelector('textarea')).toBeNull()
  expect(pane?.textContent).not.toContain('Agent instructions')
})

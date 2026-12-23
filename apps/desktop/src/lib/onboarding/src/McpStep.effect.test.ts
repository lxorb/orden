import type { McpFound } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const { gate, registerSetupParts } = await import('./api')
const { setup } = await import('./setup-state.svelte')
const { stepAfter } = await import('./flow')
const McpStep = (await import('./McpStep.svelte')).default

const FOUND = [{ source: 'claude-desktop', sourceName: 'Claude Desktop', path: '/a', servers: [] }]
let scanned: () => Promise<McpFound[]>
registerSetupParts({
  'mcp-scan': () => Promise.resolve({ default: () => scanned() }),
  'mcp-import': () => import('../test/FakeMcpImport.svelte'),
})
let close: (() => void) | undefined
afterEach(() => {
  close?.()
  close = undefined
  document.body.innerHTML = ''
  gate.showing = false
  setup.mcp = null
  localStorage.clear()
})
describe('the MCP servers of other apps during setup', () => {
  test('come right after the AI when another app has one Orden can bring', async () => {
    scanned = () => Promise.resolve(FOUND)
    setup.begin(true)
    await setup.look()
    await vi.waitFor(() => expect(setup.reach.mcpFound).toBe(true))
    expect(stepAfter('ai', setup.answers, setup.reach)).toBe('mcp')
  })
  test('are skipped when there are none to bring, or the apps cannot be looked through', async () => {
    for (const scan of [() => Promise.resolve([]), () => Promise.reject(new Error('no config'))]) {
      scanned = () => Promise.resolve(FOUND)
      await setup.look()
      await vi.waitFor(() => expect(setup.reach.mcpFound).toBe(true))
      scanned = scan
      await setup.look()
      await vi.waitFor(() => expect(setup.reach.mcpFound).toBe(false))
      expect(stepAfter('ai', setup.answers, setup.reach)).toBe('welcome')
    }
  })
})
describe('the MCP step', () => {
  async function shown() {
    scanned = () => Promise.resolve(FOUND)
    setup.begin(true)
    await setup.look()
    await vi.waitFor(() => expect(setup.reach.mcpFound).toBe(true))
    for (let left = 20; setup.step !== 'mcp' && left > 0; left--) setup.next(setup.step)
    expect(setup.step).toBe('mcp')
    const target = document.createElement('div')
    document.body.append(target)
    const made = mount(McpStep, { target, intro: false })
    close = () => void unmount(made)
    flushSync()
    const button = (label: string) =>
      [...target.querySelectorAll('button')].find((one) => one.textContent.trim().startsWith(label))
    await vi.waitFor(() => expect(button('Import 1')).toBeDefined())
    return { target, button }
  }
  test('says what the servers are for and moves on when skipped', async () => {
    const { target, button } = await shown()
    expect(target.querySelector('h1')?.textContent).toBe('Bring your MCP servers')
    expect(button('Continue')?.disabled).toBe(true)
    button('Skip')?.click()
    flushSync()
    expect(setup.step).toBe('welcome')
  })
  test('lets the setup go on once servers were brought', async () => {
    const { button } = await shown()
    button('Import 1')?.click()
    flushSync()
    expect(button('Skip')).toBeUndefined()
    expect(button('Continue')?.disabled).toBe(false)
    button('Continue')?.click()
    flushSync()
    expect(setup.step).toBe('welcome')
  })
})

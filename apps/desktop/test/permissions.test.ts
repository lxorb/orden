import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
interface Capability {
  platforms: string[]
  permissions: string[]
  webviews?: string[]
  windows?: string[]
}
function capabilityIn(path: string): Capability {
  const held = JSON.parse(read(path)) as Omit<Capability, 'permissions'> & {
    permissions: (string | { identifier: string })[]
  }
  return { ...held, permissions: held.permissions.map((one) => (typeof one === 'string' ? one : one.identifier)) }
}
const capabilities = capabilityIn('../src-tauri/capabilities/default.json')
const mobile = capabilityIn('../src-tauri/capabilities/mobile.json')
const NEEDS: Record<string, string> = {
  minimize: 'core:window:allow-minimize',
  toggleMaximize: 'core:window:allow-toggle-maximize',
  isMaximized: 'core:window:allow-is-maximized',
  setAlwaysOnTop: 'core:window:allow-set-always-on-top',
  outerPosition: 'core:window:allow-outer-position',
  outerSize: 'core:window:allow-outer-size',
  scaleFactor: 'core:window:allow-scale-factor',
  close: 'core:window:allow-close',
  destroy: 'core:window:allow-destroy',
  setTitle: 'core:window:allow-set-title',
}
const CRATE = new Set(['onCloseRequested', 'onResized', 'setFullscreen', 'isFullscreen'])
const FULL_SCREEN = ['core:window:allow-set-fullscreen', 'core:window:allow-is-fullscreen']
const TAKING = ['core:window:allow-set-focus', 'core:webview:allow-set-webview-focus']
function sources(): [string, string][] {
  const root = fileURLToPath(new URL('../src/', import.meta.url))
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(ts|svelte)$/.test(name) && !name.endsWith('.test.ts'))
    .map((name) => [name, readFileSync(join(root, name), 'utf8')])
}
function windowMethods(): string[] {
  const source = read('../src/lib/platform/src/tauri.ts')
  const [, block] = /interface WindowLike \{([\s\S]*?)\n\}/.exec(source) ?? []
  if (block === undefined) throw new Error('WindowLike interface not found in tauri.ts')
  return [...block.matchAll(/^\s{2}(\w+)\(/gm)].map(([, name = '']) => name)
}
describe('window permissions', () => {
  test('every window command the app can call is granted', () => {
    const missing = windowMethods()
      .filter((name) => !CRATE.has(name))
      .filter((name) => !capabilities.permissions.includes(NEEDS[name] ?? `unmapped:${name}`))
    expect(missing, `ungranted or unmapped: ${missing.join(', ')}`).toEqual([])
  })
  test('nothing in the page takes the keyboard or the front past the crate', () => {
    const calling = sources()
      .filter(([, text]) => text.includes('.setFocus('))
      .map(([name]) => name)
    expect(calling).toEqual([])
    expect(capabilities.permissions.filter((one) => TAKING.includes(one))).toEqual([])
  })
  test('full screen is the crate’s, so the window plugin’s is not granted', () => {
    for (const build of [capabilities, mobile]) {
      expect(build.permissions.filter((one) => FULL_SCREEN.includes(one))).toEqual([])
    }
  })
  test('nothing is granted that the app never calls', () => {
    const used = new Set([...Object.values(NEEDS), 'core:window:allow-set-theme'])
    const stale = capabilities.permissions
      .filter((one) => one.startsWith('core:window:') || one.startsWith('core:webview:allow-'))
      .filter((one) => one !== 'core:window:allow-start-dragging')
      .filter((one) => !used.has(one))
    expect(stale).toEqual([])
  })
})
function desktopOnlyPlugins(): string[] {
  const cargo = read('../src-tauri/Cargo.toml')
  const [, block] = /\[target\.'cfg\(any\(target_os = "windows".*\n([\s\S]*?)(?:\n\[|$)/.exec(cargo) ?? []
  if (block === undefined) throw new Error('no desktop-only dependencies in Cargo.toml')
  return [...block.matchAll(/^tauri-plugin-([a-z-]+)/gm)].map(([, name = '']) => name)
}
describe('files', () => {
  test('are written by the app’s own commands, so no build grants the fs plugin', () => {
    for (const [build, granted] of [
      ['desktop', capabilities.permissions],
      ['phone', mobile.permissions],
    ] as const) {
      expect(
        granted.filter((one) => one.startsWith('fs:')),
        `${build} grants the fs plugin`,
      ).toEqual([])
    }
  })
})
describe('webview labels', () => {
  test('the desktop capability names webviews rather than windows', () => {
    expect(capabilities.webviews).toBeDefined()
    expect(capabilities.windows).toBeUndefined()
  })
  function labelShape(): string {
    const source = read('../src-tauri/src/launch.rs')
    const [, block] = /fn free_label\(([\s\S]*?)\n\}/.exec(source) ?? []
    const [, format] = /format!\("([^"]+)"/.exec(block ?? '') ?? []
    if (format === undefined) throw new Error('no window label format in free_label')
    return format
  }
  const matches = (pattern: string, label: string) =>
    new RegExp(`^${pattern.replace(/\[0-9\]/g, '\\d').replace(/\*/g, '.*')}$`).test(label)
  test('the label the crate hands out is covered', () => {
    expect(labelShape()).toBe('orden-{}')
    for (const label of ['main', 'orden-2', 'orden-3', 'orden-17', 'orden-1000']) {
      expect(
        (capabilities.webviews ?? []).some((pattern) => matches(pattern, label)),
        `${label} is granted nothing`,
      ).toBe(true)
    }
  })
  test('the phone has one window and names it', () => {
    expect(mobile.windows).toEqual(['main'])
  })
})
describe('phone permissions', () => {
  test('the two files divide the platforms between them', () => {
    expect([...capabilities.platforms].sort()).toEqual(['linux', 'macOS', 'windows'])
    expect([...mobile.platforms].sort()).toEqual(['android', 'iOS'])
    const both = mobile.platforms.filter((one) => capabilities.platforms.includes(one))
    expect(both, 'a platform in both files gets both sets of permissions').toEqual([])
  })
  test('the phone grants nothing for a plugin it does not have', () => {
    const plugins = desktopOnlyPlugins()
    expect(plugins).toContain('updater')
    const wrong = mobile.permissions.filter((one) => plugins.some((plugin) => one.startsWith(`${plugin}:`)))
    expect(wrong, `granted to a build without the plugin: ${wrong.join(', ')}`).toEqual([])
  })
  test('the phone has no window commands, because it has no title bar', () => {
    const chrome = mobile.permissions.filter(
      (one) => one.startsWith('core:window:allow-') || one.startsWith('core:webview:allow-'),
    )
    expect(chrome).toEqual([])
  })
})

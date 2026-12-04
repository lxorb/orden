import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { allowed, own } from '../src/permissions'

vi.mock('electron', () => ({ BrowserWindow: vi.fn(), screen: {} }))
const { away, REGIONS, THROUGH } = await import('../src/windows')
const DRAG = readFileSync(
  join(import.meta.dirname, '..', '..', 'desktop', 'src-tauri', 'src', 'window_drag.js'),
  'utf8',
)
function listed(name: string): string[] {
  const body = new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`).exec(DRAG)?.[1] ?? ''
  return [...body.matchAll(/'([\w-]+)'/g)].map(([, one = '']) => one)
}
describe('the permissions of a page', () => {
  it('are only for Orden itself', () => {
    expect(own('tauri://localhost/index.html')).toBe(true)
    expect(own('tauri://elsewhere/')).toBe(false)
    expect(own('https://localhost/')).toBe(false)
    expect(own('not a link')).toBe(false)
    expect(own(undefined)).toBe(false)
  })
  it('give Orden the microphone, the camera and the clipboard', () => {
    expect(allowed('media', 'tauri://localhost/', ['audio'])).toBe(true)
    expect(allowed('media', 'tauri://localhost/', ['audio', 'video'])).toBe(true)
    expect(allowed('clipboard-read', 'tauri://localhost/')).toBe(true)
    expect(allowed('clipboard-sanitized-write', 'tauri://localhost/')).toBe(true)
    expect(allowed('fullscreen', 'tauri://localhost/')).toBe(true)
  })
  it('refuse what Orden does not use and every other page', () => {
    for (const permission of ['geolocation', 'notifications', 'midi', 'display-capture', 'openExternal', 'hid'])
      expect(allowed(permission, 'tauri://localhost/'), permission).toBe(false)
    expect(allowed('media', 'https://example.com/', ['audio'])).toBe(false)
    expect(allowed('media', 'tauri://localhost/', ['screen'])).toBe(false)
  })
})
describe('the drag regions', () => {
  it('leave every element the drag script calls clickable to the page', () => {
    const tags = listed('CLICKABLE')
    const roles = listed('ROLES')
    expect(tags).toContain('BUTTON')
    expect(roles).toContain('tab')
    for (const tag of tags) expect(REGIONS).toContain(tag.toLowerCase())
    for (const role of roles) expect(REGIONS).toContain(`[role="${role}"]`)
    expect(REGIONS).toContain('[contenteditable]:not([contenteditable="false"])')
    expect(REGIONS).toContain('[tabindex]:not([tabindex="-1"])')
  })
  it('drag where the script drags and nowhere it does not', () => {
    expect(REGIONS).toContain('[data-tauri-drag-region="false"]')
    expect(REGIONS).toMatch(/\[data-tauri-drag-region="deep"\] \{ app-region: drag \}$/)
  })
  it('keep the free part of the tab strip, which a lane over all of it lets the pointer through', () => {
    const strip = readFileSync(
      join(import.meta.dirname, '..', '..', 'desktop', 'src', 'lib', 'tab-strip', 'src', 'Tabs.svelte'),
      'utf8',
    )
    expect(strip).toMatch(new RegExp(`<div class="lane" ${THROUGH}[ >]`))
    expect(/\.lane \{[^}]*\}/.exec(strip)?.[0]).toContain('pointer-events: none')
    expect(REGIONS).toContain(`> :not([${THROUGH}], [data-tauri-drag-region])`)
    expect(REGIONS).toContain(`> [${THROUGH}] > :not([data-tauri-drag-region])`)
  })
  it('keep the probes off the screen from taking the focus', () => {
    expect(away({ ORDEN_OFF_SCREEN: '1' })).toBe(true)
    expect(away({ ORDEN_OFF_SCREEN: '0' })).toBe(false)
    expect(away({})).toBe(false)
  })
})

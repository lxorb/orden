import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

describe('the canvas bar against a side', () => {
  const svelte = readFileSync(join(import.meta.dirname, '../src/lib/canvas/src/CanvasBar.svelte'), 'utf8')
  const rule = (selector: string) =>
    new RegExp(`(?<!,)\\n  ${selector.replace(/[.()[\]']/g, '\\$&')} \\{([^}]*)\\}`).exec(svelte)?.[1] ?? ''
  test('has the panel before the bar', () => {
    expect(svelte.indexOf('class="orden-layer panel"')).toBeLessThan(svelte.indexOf('class="bar"'))
  })
  test('opens the panel to the right of a bar on the left, and to the left of one on the right', () => {
    expect(rule('.cluster.left')).toContain('flex-direction: row-reverse;')
    expect(rule('.cluster.right')).toContain('flex-direction: row;')
  })
  test('sits flush against the edge it is docked to, with no edge drawn there', () => {
    expect(rule('.cluster')).toContain('bottom: 0;')
    expect(rule('.cluster.top')).toContain('top: 0;')
    expect(rule('.cluster.left')).toContain('left: 0;')
    expect(rule('.cluster.right')).toContain('right: 0;')
    expect(rule('.bar')).toContain('border-bottom: none;')
    expect(rule('.cluster.top .bar')).toContain('border-top: none;')
    expect(rule('.cluster.left .bar')).toContain('border-left: none;')
    expect(rule('.cluster.right .bar')).toContain('border-right: none;')
  })
  test('can be moved to another edge with a mouse as well as a finger or a pen', () => {
    expect(svelte).toContain('aria-label="Move the bar"')
    expect(svelte).not.toMatch(/\{#if [^}]*\}\s*<span\s+class="grip"/)
  })
})

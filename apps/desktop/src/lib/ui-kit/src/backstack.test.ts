import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const SOURCE = fileURLToPath(new URL('../../../', import.meta.url))
const app = readFileSync(`${SOURCE}App.svelte`, 'utf8')
test('the drawer is registered on whether a side is covered, not on which panel', () => {
  expect(app).toContain('const covered = $derived(!!workspace.panel)')
  expect(app).toContain('closeOnBack(covered && !onPhone, () => workspace.closePanel())')
  expect(app).toContain('const coveredRight = $derived(rightOpen)')
  expect(app).toContain('closeOnBack(coveredRight, () => workspace.closeRight())')
})
test('and never on the panel itself, which is what took the app away', () => {
  expect(app).not.toContain('closeOnBack(!!workspace.panel')
  expect(app).not.toContain('closeOnBack(!!workspace.rightPanel')
})
test('and its layer too, with no opener, so the tab that switched the panel is never drawn as pressed', () => {
  expect(app).toContain('viewport.drawer && covered ? overlays.show(() => workspace.closePanel(), undefined, null)')
  expect(app).toContain(
    'viewport.drawer && coveredRight ? overlays.show(() => workspace.closeRight(), undefined, null)',
  )
  expect(app).not.toMatch(/workspace\.panel \? overlays\.show/)
})
